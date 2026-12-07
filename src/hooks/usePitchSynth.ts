import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { AudioEngine } from "../lib/audio-engine";
import { CanvasFrameSource } from "../lib/canvas-frame";
import type { Detection } from "../lib/detection-gate";
import { DetectionGate } from "../lib/detection-gate";
import { describeHands, diagnosticsActive, recordPitch } from "../lib/diagnostics";
import { FingerClassifier } from "../lib/finger-classifier";
import type { FingerState } from "../lib/finger-classifier";
import { displayLandmarks, projectPoint, projectionFor } from "../lib/hand-geometry";
import { HandReader } from "../lib/hand-readings";
import { HandVisionRenderer } from "../lib/hand-renderer";
import { MovementAnalyzer } from "../lib/movement-analyzer";
import type { MoveSample } from "../lib/movement-analyzer";
import { frequencyFor, readPitch, type PitchWindow } from "../lib/pitch-mapping";
import { advanceVoiceState, createVoiceState, STILL_SPEED } from "../lib/pitch-state";
import type { PitchVoiceState } from "../lib/pitch-state";
import { RenderCache } from "../lib/render-cache";
import { FINGER_NAMES } from "../types/hand";
import type { FingerKey, HandFrame } from "../types/hand";
import type { PitchSnapshot, PitchVoice } from "../types/pitch";
import { EMPTY_PITCH_SNAPSHOT } from "../types/pitch";

/**
 * The readout is a display: 10 Hz is past the point where a musician can see
 * a difference, and it keeps the whole React tree off the 60 Hz path.
 */
const PUBLISH_INTERVAL_MS = 100;
const PULSE_MS = 420;

/** States worth drawing, mapped onto the three marker tones. */
const MARKER_TONE: Partial<Record<FingerState, "detected" | "unstable">> = {
  OPEN: "detected",
  PARTIALLY_OPEN: "detected",
  UNSTABLE: "unstable",
  OCCLUDED: "unstable",
};

export interface UsePitchSynthParams {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  frameRef: RefObject<HandFrame>;
  audioRef: RefObject<AudioEngine | null>;
  window: PitchWindow;
  sensitivity: number;
  smoothing: number;
  responseMs: number;
  deadZone: number;
  instrument: string;
  enabled: boolean;
}

/**
 * Turns independently classified fingertips into continuous pitch voices.
 *
 * The classifier decides whether a finger may sound; the movement analyzer
 * reports how it is moving; the pitch state machine smooths Y and schedules
 * frequency ramps. Hidden, folded and occluded fingers never reach audio.
 *
 * Recognition runs once per detection and the canvas draws from a cache, both
 * handled by DetectionGate and RenderCache, so this hook only owns the musical
 * mapping.
 */
export function usePitchSynth({
  canvasRef,
  frameRef,
  audioRef,
  window: pitchWindow,
  sensitivity,
  smoothing,
  responseMs,
  deadZone,
  instrument,
  enabled,
}: UsePitchSynthParams): { snapshot: PitchSnapshot } {
  const [snapshot, setSnapshot] = useState<PitchSnapshot>(EMPTY_PITCH_SNAPSHOT);

  const leftClassifierRef = useRef<FingerClassifier | null>(null);
  const rightClassifierRef = useRef<FingerClassifier | null>(null);
  if (!leftClassifierRef.current) leftClassifierRef.current = new FingerClassifier("left");
  if (!rightClassifierRef.current) rightClassifierRef.current = new FingerClassifier("right");

  const movementRef = useRef<MovementAnalyzer | null>(null);
  if (!movementRef.current) movementRef.current = new MovementAnalyzer();

  const rendererRef = useRef<HandVisionRenderer | null>(null);
  if (!rendererRef.current) rendererRef.current = new HandVisionRenderer();

  const feelRef = useRef({ window: pitchWindow, sensitivity, smoothing, responseMs, deadZone });
  feelRef.current = { window: pitchWindow, sensitivity, smoothing, responseMs, deadZone };

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    const leftClassifier = leftClassifierRef.current;
    const rightClassifier = rightClassifierRef.current;
    const movement = movementRef.current;
    const renderer = rendererRef.current;
    if (!canvas || !leftClassifier || !rightClassifier || !movement || !renderer) return;

    const reader = new HandReader(leftClassifier, rightClassifier);
    const frameSource = new CanvasFrameSource();
    const gate = new DetectionGate();
    const cache = new RenderCache();
    const states = new Map<FingerKey, PitchVoiceState>();
    const moves = new Map<FingerKey, MoveSample>();
    const seen = new Set<FingerKey>();

    let raf = 0;
    let lastPublish = 0;
    let visibleHands = 0;
    let handsLine = "—";
    let analysisCost = 0;
    let latency = 0;
    let passes = 0;
    let passWindow = performance.now();
    let analysisHz = 0;
    let signature = "";

    const releaseAll = () => {
      states.clear();
      audioRef.current?.pitchReleaseAll();
      movement.reset();
      leftClassifier.reset();
      rightClassifier.reset();
      gate.reset();
      cache.clear();
      moves.clear();
      seen.clear();
      visibleHands = 0;
    };

    const analyse = (detection: Detection, width: number, height: number) => {
      const { hands, frame, clock, dt, fresh } = detection;
      const started = performance.now();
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

      cache.clear();
      moves.clear();
      seen.clear();
      visibleHands = hands.length;

      for (const [hand, readings] of [
        [leftHand, leftReadings] as const,
        [rightHand, rightReadings] as const,
      ]) {
        if (!hand) continue;

        // The wireframe and chip describe what the tracker currently sees, so
        // a slow lock or a fading detection is visible, not guessed.
        let held = 0;
        for (const finger of FINGER_NAMES) {
          if (readings[finger]?.active === true) held += 1;
        }
        const confidence = hand.score > 0 ? Math.min(1, hand.score) : 1;
        cache.hands.push({
          side: hand.handedness,
          label: hand.handedness === "left" ? "Left hand" : "Right hand",
          detail: `${Math.round(confidence * 100)}% · ${held} of 5 held`,
          points: displayLandmarks(hand).map((point) =>
            projectPoint(point.x, point.y, projection),
          ),
          confidence,
        });

        for (const finger of FINGER_NAMES) {
          const reading = readings[finger];
          if (!reading || !reading.visible) continue;

          const key = `${hand.handedness}:${finger}` as FingerKey;
          const move = movement.update(key, reading.x, reading.y, clock);
          if (move) moves.set(key, move);
          const point = projectPoint(reading.x, reading.y, projection);
          const lean = move ? Math.max(-26, Math.min(26, move.vy * 26)) : 0;

          if (!reading.active) {
            const tone = MARKER_TONE[reading.state];
            if (tone) {
              cache.tips.push({
                x: point.x,
                y: point.y,
                active: false,
                extension: reading.extension,
                label: null,
                pulse: 0,
                tone,
                changedAt: 0,
              });
            }
            continue;
          }

          seen.add(key);
          let state = states.get(key);

          if (!state) {
            state = createVoiceState(reading.y, feel, clock, reading.extension);
            state.velocity = 0.72 + Math.min(0.24, (move?.speed ?? 0) * 0.2);
            states.set(key, state);
            // The lift is handed over with the attack, so a soft finger starts
            // soft instead of blooming at full volume and dropping back.
            audioRef.current?.pitchOn(key, state.midi, state.velocity, state.level);
            renderer.burst(point.x, point.y, 0.55);
          } else {
            const step = advanceVoiceState(
              state,
              reading.y,
              dt,
              feel,
              clock,
              reading.extension,
            );
            if (step.midiChanged) {
              audioRef.current?.pitchTo(key, state.midi, step.glide);
            }
            if (step.levelChanged) {
              audioRef.current?.pitchLevel(key, state.level);
            }
          }

          const pitch = readPitch(state.midi);
          renderer.emit(point.x, point.y, dt);
          cache.tips.push({
            x: point.x,
            y: point.y,
            active: true,
            extension: reading.extension,
            label: pitch.note,
            finger,
            pulse: 0,
            tone: "active",
            lean,
            changedAt: state.noteChangedAt,
          });
        }
      }

      if (diagnosticsActive()) {
        handsLine = describeHands([
          { hand: leftHand, readings: leftReadings },
          { hand: rightHand, readings: rightReadings },
        ]);

        // Detection start → the moment the audio commands for this frame were
        // issued: inference, recognition and mapping.
        if (fresh) {
          const measured = performance.now() - clock;
          latency += (measured - latency) * 0.2;
        }
      }

      // Voices whose finger left ACTIVE release independently.
      for (const key of [...states.keys()]) {
        if (seen.has(key)) continue;
        states.delete(key);
        audioRef.current?.pitchOff(key);
      }

      const cost = performance.now() - started;
      analysisCost = analysisCost === 0 ? cost : analysisCost + (cost - analysisCost) * 0.2;
      passes += 1;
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

      if (now - lastPublish >= PUBLISH_INTERVAL_MS) {
        lastPublish = now;
        const voices: PitchVoice[] = [];
        let lead: PitchVoice | null = null;

        for (const [key, state] of states) {
          const [hand, finger] = key.split(":") as [PitchVoice["hand"], string];
          const reading = readPitch(state.midi);
          const move = moves.get(key);
          const voice: PitchVoice = {
            key,
            finger,
            hand,
            phase: state.phase,
            state: "OPEN",
            movement: move?.direction ?? "stationary",
            movementSpeed: move?.speed ?? 0,
            midi: state.midi,
            note: reading.note,
            octave: reading.octave,
            hz: frequencyFor(state.midi),
            cents: reading.cents,
            direction: state.speed > STILL_SPEED ? 1 : state.speed < -STILL_SPEED ? -1 : 0,
            speed: state.speed,
            velocity: state.velocity,
            level: state.level,
          };
          voices.push(voice);
          if (!lead || Math.abs(voice.speed) > Math.abs(lead.speed)) lead = voice;
        }

        const nextSignature = [
          visibleHands,
          ...voices.map(
            (voice) =>
              `${voice.key}:${voice.note}:${Math.round(voice.cents / 5)}:${Math.round(
                voice.level * 100,
              )}:${voice.phase}:${voice.movement}`,
          ),
        ].join("|");

        if (nextSignature !== signature) {
          signature = nextSignature;
          setSnapshot({ voices, lead, handsVisible: visibleHands });
        }

        if (diagnosticsActive()) {
          if (now - passWindow >= 1000) {
            analysisHz = Math.round((passes * 1000) / (now - passWindow));
            passes = 0;
            passWindow = now;
          }
          recordPitch({
            analysisMs: Math.round(analysisCost * 10) / 10,
            analysisHz,
            latencyMs: Math.round(latency),
            voices: states.size,
            lead: lead ? `${lead.note} ${lead.finger}` : null,
            level: lead ? lead.level : 0,
            handsLine,
          });
        }
      }
    };

    raf = requestAnimationFrame(frameLoop);

    // A hidden tab stops requestAnimationFrame, so without this the last chord
    // or bend would keep sounding until the performer came back.
    const onVisibility = () => {
      if (document.hidden) releaseAll();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", releaseAll);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", releaseAll);
      releaseAll();
      setSnapshot(EMPTY_PITCH_SNAPSHOT);
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    };
    // `instrument` is a dependency so switching instruments rebuilds voices
    // with the new timbre instead of leaving stale nodes behind.
  }, [enabled, instrument, audioRef, canvasRef, frameRef]);

  return { snapshot };
}
