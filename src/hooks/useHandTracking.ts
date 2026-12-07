import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { HandLandmarker } from "@mediapipe/tasks-vision";
import { recordTracking } from "../lib/diagnostics";
import { HandIdentityTracker } from "../lib/hand-identity";
import { LandmarkSmoother } from "../lib/landmark-smoother";
import { createHandLandmarker, getActiveDelegate, toHandFrame } from "../lib/mediapipe";
import type { LandmarkerOptions } from "../lib/mediapipe";
import type { HandFrame, TrackingStatus } from "../types/hand";
import { EMPTY_HAND_FRAME } from "../types/hand";

export interface TrackingStats {
  fps: number;
  hands: number;
}

/** Real initialization phases; separate from runtime tracking status. */
export type TrackingStage =
  | "idle"
  | "loading-engine"
  | "loading-model"
  | "calibrating"
  | "ready";

export interface UseHandTrackingResult {
  status: TrackingStatus;
  stage: TrackingStage;
  error: string | null;
  stats: TrackingStats;
  /** Always points at the newest detection result; never triggers a re-render. */
  frameRef: RefObject<HandFrame>;
}

const CALIBRATION_FRAMES = 8;
const CALIBRATION_MAX_MS = 1400;

/**
 * Adaptive inference cadence. A fixed 30 fps inference on a phone that needs
 * 45 ms per frame only queues work and drops frames; backing off keeps the
 * pipeline responsive without touching recognition thresholds.
 */
const FPS_FAST = 30;
const FPS_MID = 24;
const FPS_SLOW = 20;
/** No hands for this long means nobody is performing: poll slowly. */
const IDLE_MS = 1500;

export function useHandTracking(
  videoRef: RefObject<HTMLVideoElement | null>,
  enabled: boolean,
  options: LandmarkerOptions,
  retryToken = 0,
): UseHandTrackingResult {
  const [status, setStatus] = useState<TrackingStatus>("idle");
  const [stage, setStage] = useState<TrackingStage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<TrackingStats>({ fps: 0, hands: 0 });

  const frameRef = useRef<HandFrame>({ ...EMPTY_HAND_FRAME });
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const lastHandsRef = useRef(0);

  useEffect(() => {
    if (!enabled) {
      setStatus("idle");
      setStage("idle");
      setError(null);
      frameRef.current = { ...EMPTY_HAND_FRAME };
      recordTracking({ trackingFps: 0, hands: 0 });
      return;
    }

    let cancelled = false;
    let raf = 0;
    let landmarker: HandLandmarker | null = null;
    let lastVideoTime = -1;
    let lastTimestamp = 0;
    let lastInference = 0;
    let inferenceCost = 0;
    let lastHandsSeen = performance.now();
    let frames = 0;
    let windowStart = performance.now();
    let failures = 0;
    // Landmark jitter is removed here, once, so every consumer (overlay,
    // classifier, pitch, chords) works from the same steady positions.
    const smoother = new LandmarkSmoother();
    // Identity is settled before smoothing and classification, so every
    // consumer sees the same two hands in every frame.
    const identity = new HandIdentityTracker();
    let filteredAt = 0;
    let calibrated = 0;
    let calibrationStart = 0;
    let calibrationDone = false;

    setStatus("loading");
    setStage("loading-engine");
    setError(null);

    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!landmarker || cancelled) return;
      // A hidden tab has no viewer: never spend battery on inference for it.
      if (document.hidden) return;

      const video = videoRef.current;
      if (!video || video.readyState < 2) return;
      if (video.currentTime === lastVideoTime) return;

      const now = performance.now();
      // Slow devices get a lower inference rate instead of a backlog of frames.
      let targetFps = FPS_FAST;
      if (inferenceCost > 45) targetFps = FPS_SLOW;
      else if (inferenceCost > 26) targetFps = FPS_MID;
      if (now - lastHandsSeen > IDLE_MS) targetFps = Math.min(targetFps, FPS_SLOW);
      if (now - lastInference < 1000 / targetFps) return;
      lastInference = now;
      lastVideoTime = video.currentTime;

      const timestamp = now <= lastTimestamp ? lastTimestamp + 1 : now;
      lastTimestamp = timestamp;

      try {
        const inferenceStart = performance.now();
        const result = landmarker.detectForVideo(video, timestamp);
        const cost = performance.now() - inferenceStart;
        inferenceCost = inferenceCost === 0 ? cost : inferenceCost + (cost - inferenceCost) * 0.12;
        const next = toHandFrame(result, timestamp, video.videoWidth, video.videoHeight);
        next.hands = identity.assign(next.hands, timestamp);
        if (next.hands.length > 0) {
          const dt =
            filteredAt === 0
              ? 1 / FPS_FAST
              : Math.min(0.1, Math.max(0.005, (timestamp - filteredAt) / 1000));
          filteredAt = timestamp;
          smoother.apply(next.hands, dt);
        } else {
          smoother.reset();
        }
        frameRef.current = next;
        if (next.hands.length > 0) lastHandsSeen = now;
        failures = 0;

        // Calibration is real work: wait for a few detections before declaring
        // the tracker ready, and never show ready before that point.
        if (!calibrationDone) {
          calibrated += 1;
          if (calibrated >= CALIBRATION_FRAMES || now - calibrationStart >= CALIBRATION_MAX_MS) {
            calibrationDone = true;
            setStage("ready");
          }
        }

        frames += 1;
        if (now - windowStart >= 800) {
          const fps = Math.round((frames * 1000) / (now - windowStart));
          const hands = frameRef.current.hands.length;
          recordTracking({
            trackingFps: fps,
            hands,
            inferenceMs: Math.round(inferenceCost * 10) / 10,
            delegate: getActiveDelegate() ?? "—",
          });
          if (hands !== lastHandsRef.current || Math.abs(fps - stats.fps) > 4) {
            lastHandsRef.current = hands;
            setStats({ fps, hands });
          }
          frames = 0;
          windowStart = now;
        }
      } catch {
        failures += 1;
        if (failures === 25) {
          setError("Hand tracking stopped responding. Try reloading the page.");
          setStatus("error");
        }
      }
    };

    createHandLandmarker(optionsRef.current, (next) => {
      if (cancelled) return;
      setStage(next === "engine" ? "loading-engine" : next === "model" ? "loading-model" : "calibrating");
    })
      .then((created) => {
        if (cancelled) {
          created.close();
          return;
        }
        landmarker = created;
        landmarkerRef.current = created;
        calibrationStart = performance.now();
        setStatus("ready");
        setStage("calibrating");
        raf = requestAnimationFrame(loop);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStatus("error");
        setStage("idle");
        setError(
          err instanceof Error
            ? `Hand tracking failed to load: ${err.message}`
            : "Hand tracking failed to load.",
        );
      });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      frameRef.current = { ...EMPTY_HAND_FRAME };
      smoother.reset();
      identity.reset();
      recordTracking({ trackingFps: 0, hands: 0 });
      landmarkerRef.current = null;
      landmarker?.close();
      landmarker = null;
    };
    // `stats` is intentionally excluded: it is written here, never read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, videoRef, retryToken]);

  // Live-update the confidence thresholds without rebuilding the landmarker.
  useEffect(() => {
    const landmarker = landmarkerRef.current;
    if (!landmarker || status !== "ready") return;
    try {
      landmarker.setOptions({
        numHands: options.numHands,
        minHandDetectionConfidence: options.minHandDetectionConfidence,
        minHandPresenceConfidence: options.minHandPresenceConfidence,
        minTrackingConfidence: options.minTrackingConfidence,
      });
    } catch {
      // Older builds may not support live option updates; defaults still work.
    }
  }, [
    status,
    options.numHands,
    options.minHandDetectionConfidence,
    options.minHandPresenceConfidence,
    options.minTrackingConfidence,
  ]);

  return { status, stage, error, stats, frameRef };
}
