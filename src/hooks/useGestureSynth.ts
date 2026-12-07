import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { AudioEngine } from "../lib/audio-engine";
import { CanvasFrameSource } from "../lib/canvas-frame";
import type { Detection } from "../lib/detection-gate";
import { DetectionGate } from "../lib/detection-gate";
import {
  chordFor,
  type Chord,
  type ChordMode,
  type ChordVoicing,
  type KeyId,
} from "../lib/gesture-chords";
import {
  GestureHandTracker,
  degreeFromPose,
  modeFromPose,
  octaveShiftFromPose,
  voicingFromPose,
} from "../lib/gesture-poses";
import { FingerClassifier } from "../lib/finger-classifier";
import { HandReader } from "../lib/hand-readings";
import {
  displayLandmarks,
  fingertipsOf,
  pointAt,
  projectPoint,
  projectionFor,
} from "../lib/hand-geometry";
import { HandVisionRenderer } from "../lib/hand-renderer";
import { RenderCache } from "../lib/render-cache";
import type { HandFrame } from "../types/hand";
import type { PianoNote } from "../types/piano";

export interface GestureSnapshot {
  chordName: string | null;
  chordNotes: PianoNote[];
  degree: number | null;
  voicing: ChordVoicing | null;
  mode: ChordMode;
  octaveShift: number;
  leftPresent: boolean;
  rightPresent: boolean;
}

export const EMPTY_GESTURE_SNAPSHOT: GestureSnapshot = {
  chordName: null,
  chordNotes: [],
  degree: null,
  voicing: null,
  mode: "diatonic",
  octaveShift: 0,
  leftPresent: false,
  rightPresent: false,
};

export interface UseGestureSynthParams {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  frameRef: RefObject<HandFrame>;
  audioRef: RefObject<AudioEngine | null>;
  keyId: KeyId;
  baseOctave: number;
  sensitivity: number;
  smoothing: number;
  enabled: boolean;
}

export interface UseGestureSynthResult {
  snapshot: GestureSnapshot;
  handsVisible: number;
}

/** A chord has to hold this long before it replaces the sounding one. */
const CHORD_SETTLE_MS = 120;
/** Grace period so a single dropped detection does not cut the chord. */
const MUTE_GRACE_MS = 190;
const PULSE_MS = 700;

/**
 * Turns both hand poses into chords. Left hand picks the degree and the
 * major/minor tilt, right hand picks the voicing and the octave. A chord is
 * only retriggered when its identity changes and the pose has settled, so
 * tracking jitter never machine-guns notes.
 *
 * Recognition is driven by detections and the canvas draws from a cache, both
 * handled by DetectionGate and RenderCache; this hook owns chord selection.
 */
export function useGestureSynth({
  canvasRef,
  frameRef,
  audioRef,
  keyId,
  baseOctave,
  sensitivity,
  smoothing,
  enabled,
}: UseGestureSynthParams): UseGestureSynthResult {
  const [snapshot, setSnapshot] = useState<GestureSnapshot>(EMPTY_GESTURE_SNAPSHOT);
  const [handsVisible, setHandsVisible] = useState(0);

  const leftClassifierRef = useRef<FingerClassifier | null>(null);
  const rightClassifierRef = useRef<FingerClassifier | null>(null);
  if (!leftClassifierRef.current) leftClassifierRef.current = new FingerClassifier("left");
  if (!rightClassifierRef.current) rightClassifierRef.current = new FingerClassifier("right");

  const rendererRef = useRef<HandVisionRenderer | null>(null);
  if (!rendererRef.current) rendererRef.current = new HandVisionRenderer();

  const keyRef = useRef(keyId);
  keyRef.current = keyId;
  const octaveRef = useRef(baseOctave);
  octaveRef.current = baseOctave;
  const feelRef = useRef({ sensitivity, smoothing });
  feelRef.current = { sensitivity, smoothing };

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    const leftClassifier = leftClassifierRef.current;
    const rightClassifier = rightClassifierRef.current;
    if (!canvas || !renderer || !leftClassifier || !rightClassifier) return;

    const reader = new HandReader(leftClassifier, rightClassifier);
    // Pose reading holds no state, so one instance serves both hands.
    const tracker = new GestureHandTracker();
    const frameSource = new CanvasFrameSource();
    const gate = new DetectionGate();
    const cache = new RenderCache();

    let raf = 0;
    let active: { id: string; name: string; notes: PianoNote[] } | null = null;
    let pending: { chord: Chord; since: number; velocity: number } | null = null;
    let lastVoicing: ChordVoicing = "root";
    let lastShift = 0;
    let lastChordAt = 0;
    let lastBrightness = -1;
    let pulseAt = -PULSE_MS;
    let signature = "";
    let knownHands = -1;

    const release = () => {
      if (!active) return;
      for (const note of active.notes) audioRef.current?.noteOff(note);
      active = null;
    };

    const attack = (chord: Chord, velocity: number, clock: number) => {
      release();
      for (const note of chord.notes) audioRef.current?.noteOn(note, velocity);
      active = { id: chord.id, name: chord.name, notes: chord.notes };
      pulseAt = clock;
    };

    const resetAll = () => {
      release();
      audioRef.current?.releaseAll();
      pending = null;
      signature = "";
      knownHands = -1;
      gate.reset();
      cache.clear();
      leftClassifier.reset();
      rightClassifier.reset();
      setSnapshot(EMPTY_GESTURE_SNAPSHOT);
      setHandsVisible(0);
    };

    const analyse = (detection: Detection, width: number, height: number) => {
      const { hands, frame, clock, dt } = detection;
      const projection = projectionFor(frame.videoWidth, frame.videoHeight, width, height);
      const aspect =
        frame.videoWidth > 0 && frame.videoHeight > 0
          ? frame.videoWidth / frame.videoHeight
          : 16 / 9;

      const feel = feelRef.current;
      const { leftHand, rightHand, leftReadings, rightReadings } = reader.read(
        hands,
        aspect,
        clock,
        feel,
      );
      const leftPose = tracker.update(leftHand, leftReadings, aspect);
      const rightPose = tracker.update(rightHand, rightReadings, aspect);

      const degree = degreeFromPose(leftPose);
      const mode = modeFromPose(leftPose);
      const detectedVoicing = voicingFromPose(rightPose);
      if (detectedVoicing) lastVoicing = detectedVoicing;
      // Dropping the right hand keeps the current voicing and octave, so
      // changing hands never transposes the chord under your fingers.
      if (rightPose.present) lastShift = octaveShiftFromPose(rightPose);
      const shift = lastShift;

      let target: Chord | null = null;
      if (degree !== null) {
        target = chordFor({
          keyId: keyRef.current,
          degree,
          mode,
          voicing: lastVoicing,
          baseOctave: octaveRef.current,
          octaveShift: shift,
        });
      }

      const handHeight = rightPose.present ? rightPose.height : 0.55;
      // A higher floor keeps the chords full instead of whisper-quiet.
      const velocity = 0.65 + handHeight * 0.35;

      if (Math.abs(handHeight - lastBrightness) > 0.02) {
        lastBrightness = handHeight;
        audioRef.current?.setBrightness(handHeight);
      }

      if (!target) {
        pending = null;
        if (active && clock - lastChordAt > MUTE_GRACE_MS) release();
      } else {
        lastChordAt = clock;
        if (!active || active.id !== target.id) {
          if (!pending || pending.chord.id !== target.id) {
            pending = { chord: target, since: clock, velocity };
          } else if (clock - pending.since >= CHORD_SETTLE_MS) {
            attack(pending.chord, pending.velocity, clock);
            pending = null;
          }
        } else {
          pending = null;
        }
      }

      cache.clear();

      for (const [hand, pose] of [
        [leftHand, leftPose] as const,
        [rightHand, rightPose] as const,
      ]) {
        if (!hand || !pose.present) continue;
        const confidence = hand.score > 0 ? Math.min(1, hand.score) : 1;
        cache.hands.push({
          side: hand.handedness,
          label: hand.handedness === "left" ? "Left · degree" : "Right · voicing",
          detail: `${Math.round(confidence * 100)}% · ${pose.nonThumbCount} fingers`,
          points: displayLandmarks(hand).map((point) =>
            projectPoint(point.x, point.y, projection),
          ),
          confidence,
        });
        for (const tip of fingertipsOf(hand)) {
          if (!pose.extended[tip.finger]) continue;
          const point = projectPoint(tip.x, tip.y, projection);
          if (active) renderer.emit(point.x, point.y, dt);
          cache.tips.push({
            x: point.x,
            y: point.y,
            active: active !== null,
            extension: 1,
            label: null,
            finger: tip.finger,
            pulse: 0,
            changedAt: active ? pulseAt : 0,
          });
        }
      }

      if (pulseAt === clock && active) {
        const anchor = leftHand ?? rightHand;
        if (anchor) {
          const wrist = pointAt(anchor.landmarks, 0);
          const point = projectPoint(1 - wrist.x, wrist.y, projection);
          renderer.burst(point.x, point.y, 0.7);
        }
      }

      const nextSignature = [
        active ? active.id : "",
        degree === null ? "" : String(degree),
        detectedVoicing ?? lastVoicing,
        mode,
        String(shift),
        leftPose.present ? "L" : "",
        rightPose.present ? "R" : "",
      ].join("|");

      if (nextSignature !== signature) {
        signature = nextSignature;
        setSnapshot({
          chordName: active ? active.name : null,
          chordNotes: active ? active.notes : [],
          degree,
          voicing: detectedVoicing ?? lastVoicing,
          mode,
          octaveShift: shift,
          leftPresent: leftPose.present,
          rightPresent: rightPose.present,
        });
      }

      if (hands.length !== knownHands) {
        knownHands = hands.length;
        setHandsVisible(hands.length);
      }
    };

    const frameLoop = (now: number) => {
      raf = requestAnimationFrame(frameLoop);

      const view = frameSource.begin(canvas, now);
      if (!view) return;

      const detection = gate.next(frameRef.current, now);
      if (detection) analyse(detection, view.width, view.height);

      cache.age(now, PULSE_MS);
      renderer.update(view.dt);
      renderer.draw(view.ctx, cache.tips, view.width, view.height, cache.hands);
    };

    raf = requestAnimationFrame(frameLoop);

    // Hidden tab: requestAnimationFrame pauses, so the held chord must be
    // released here or it would keep ringing with no view of the camera.
    const onVisibility = () => {
      if (document.hidden) resetAll();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", resetAll);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", resetAll);
      resetAll();
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [enabled, audioRef, canvasRef, frameRef]);

  return { snapshot, handsVisible };
}
