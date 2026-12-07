import type { RenderFingertip, RenderHand } from "./hand-renderer";

/** A fingertip marker plus the detection time its note or chord last changed. */
export interface CachedFingertip extends RenderFingertip {
  changedAt: number;
}

/**
 * One detection's drawable payload, held between detections.
 *
 * Recognition runs at the tracker's rate; the canvas runs at display rate. The
 * payload is rebuilt inside the analysis pass and then drawn, and its strike
 * pulses aged, on every display frame until the next detection replaces it.
 */
export class RenderCache {
  readonly tips: CachedFingertip[] = [];
  readonly hands: RenderHand[] = [];

  clear(): void {
    this.tips.length = 0;
    this.hands.length = 0;
  }

  /** Advances the strike pulse to this display frame. */
  age(now: number, pulseMs: number): void {
    for (const tip of this.tips) {
      tip.pulse = tip.active ? Math.max(0, 1 - (now - tip.changedAt) / pulseMs) : 0;
    }
  }
}
