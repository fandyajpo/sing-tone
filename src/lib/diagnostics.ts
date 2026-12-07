import type { FingerReadings } from "./finger-classifier";
import type { FingerName, HandSample } from "../types/hand";
import { FINGER_NAMES } from "../types/hand";

/**
 * Engine diagnostics: a tiny external store the realtime loops write into and
 * the diagnostics panel reads from.
 *
 * The loops publish at their own slow cadence (tracking once per stats window,
 * pitch ten times a second), only while the panel is open, so nothing here
 * touches the per-frame path or causes a React render during camera work.
 */

const FINGER_GLYPH: Record<FingerName, string> = {
  thumb: "T",
  index: "I",
  middle: "M",
  ring: "R",
  pinky: "P",
};

export interface HandDiagnosticInput {
  hand: HandSample | null;
  readings: FingerReadings;
}

/**
 * One compact line per visible hand: identity, detection score and the fingers
 * currently allowed to sound. Kept here so the realtime analysis pass only has
 * to hand over its readings.
 */
export function describeHands(inputs: readonly HandDiagnosticInput[]): string {
  const parts: string[] = [];
  for (const { hand, readings } of inputs) {
    if (!hand) continue;
    let glyphs = "";
    for (const finger of FINGER_NAMES) {
      if (readings[finger]?.active === true) glyphs += FINGER_GLYPH[finger];
    }
    const confidence = hand.score > 0 ? Math.min(1, hand.score) : 1;
    parts.push(
      `${hand.handedness === "left" ? "L" : "R"} ${Math.round(confidence * 100)}% ${
        glyphs || "—"
      }`,
    );
  }
  return parts.length > 0 ? parts.join(" · ") : "—";
}

export interface DiagnosticsSnapshot {
  /** Detections per second actually completed by the tracker. */
  trackingFps: number;
  hands: number;
  /** Landmark inference cost per detection, ms. */
  inferenceMs: number;
  /** Vision delegate the landmarker actually built with. */
  delegate: string;
  /** Classifier + pitch analysis per detection, ms. */
  analysisMs: number;
  /** Analyses per second; equals detection rate when frame gating works. */
  analysisHz: number;
  /** Detection start → audio command, ms. */
  latencyMs: number;
  voices: number;
  lead: string | null;
  level: number;
  handsLine: string;
}

const EMPTY: DiagnosticsSnapshot = {
  trackingFps: 0,
  hands: 0,
  inferenceMs: 0,
  delegate: "—",
  analysisMs: 0,
  analysisHz: 0,
  latencyMs: 0,
  voices: 0,
  lead: null,
  level: 0,
  handsLine: "—",
};

let snapshot: DiagnosticsSnapshot = EMPTY;
const listeners = new Set<() => void>();

/** True while someone is watching, so publishers can skip the work. */
export function diagnosticsActive(): boolean {
  return listeners.size > 0;
}

function publish(patch: Partial<DiagnosticsSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  for (const listener of listeners) listener();
}

export function recordTracking(patch: Partial<DiagnosticsSnapshot>): void {
  if (!diagnosticsActive()) return;
  publish(patch);
}

export function recordPitch(patch: Partial<DiagnosticsSnapshot>): void {
  if (!diagnosticsActive()) return;
  publish(patch);
}

export function subscribeDiagnostics(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDiagnostics(): DiagnosticsSnapshot {
  return snapshot;
}
