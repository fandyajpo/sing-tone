import { clamp01 } from "./hand-geometry";
import type { HandSample, Handedness, Landmark } from "../types/hand";

/**
 * One cutoff for the whole hand, chosen from how fast its fingertips are moving.
 *
 * A filter per landmark axis had to infer motion from that one coordinate's own
 * noise, which is why it needed a derivative estimate, a beta and 63 filter
 * objects to stay stable. The hand as a whole answers the same question more
 * reliably, and one number then serves all 21 landmarks.
 *
 * Motion is the largest fingertip move over two frames. Those are what a pitch
 * bend and a volume ride actually move, and a maximum keeps a single straightening
 * finger at full weight where an average would dilute it by four fifths. Two
 * frames rather than one is what makes a slow gesture separable from jitter: a
 * steady move grows linearly with the window while noise only grows with its
 * square root.
 *
 * Below the jitter of a resting hand the cutoff stays low and positions are
 * smoothed hard; above it the cutoff rises to pass-through, so a gesture reaches
 * the audio within a fraction of a frame. The threshold is a speed, not a
 * per-hand baseline: a baseline learned while performing would creep up during a
 * long gesture and quietly start smoothing the very motion it should follow.
 */
const STILL_CUTOFF_HZ = 2.2;
const MOVING_CUTOFF_HZ = 24;
/** Fingertip speed (frame widths per second) that is still landmark jitter. */
const STILL_SPEED = 0.09;
/** Speed at which the filter is fully open and adds no lag. */
const MOVING_SPEED = 0.16;

/** Thumb, index, middle, ring and pinky tips. */
const FINGERTIPS = [4, 8, 12, 16, 20] as const;

function follow(buffer: Float64Array, index: number, raw: number, alpha: number): number {
  const previous = buffer[index] ?? raw;
  const value = previous + (raw - previous) * alpha;
  buffer[index] = value;
  return value;
}

/** Smoothing state for one hand: its recent raw positions and its output. */
class HandFilter {
  /**
   * Smoothed positions, the filter's own output. Kept apart from the raw ones:
   * measuring speed against the output would count the filter's own lag as
   * movement and open it exactly when it should be smoothing.
   */
  private readonly previous: Float64Array;
  /** Raw positions one frame back, and two frames back, for the speed read. */
  private readonly raw: Float64Array;
  private readonly older: Float64Array;
  private primed = false;

  constructor(landmarkCount: number) {
    this.previous = new Float64Array(landmarkCount * 3);
    this.raw = new Float64Array(landmarkCount * 3);
    this.older = new Float64Array(landmarkCount * 3);
  }

  apply(landmarks: Landmark[], dt: number): void {
    if (!this.primed) {
      this.primed = true;
      for (let i = 0; i < landmarks.length; i += 1) {
        const point = landmarks[i];
        if (!point) continue;
        const base = i * 3;
        this.previous[base] = point.x;
        this.previous[base + 1] = point.y;
        this.previous[base + 2] = point.z;
      }
      this.remember(landmarks);
      this.older.set(this.raw);
      return;
    }

    const older = this.older;
    let travel = 0;
    for (const index of FINGERTIPS) {
      const point = landmarks[index];
      if (!point) continue;
      const base = index * 3;
      const dx = point.x - (older[base] ?? point.x);
      const dy = point.y - (older[base + 1] ?? point.y);
      const distance = Math.hypot(dx, dy);
      if (distance > travel) travel = distance;
    }

    const speed = travel / (2 * dt);
    const open = clamp01((speed - STILL_SPEED) / (MOVING_SPEED - STILL_SPEED));
    const cutoff = STILL_CUTOFF_HZ + (MOVING_CUTOFF_HZ - STILL_CUTOFF_HZ) * open;
    // Frame-rate independent: the same gesture gets the same smoothing at 30 or
    // 60 frames per second.
    const alpha = 1 - Math.exp(-2 * Math.PI * cutoff * dt);

    for (let i = 0; i < landmarks.length; i += 1) {
      const point = landmarks[i];
      if (!point) continue;
      const base = i * 3;
      point.x = follow(this.previous, base, point.x, alpha);
      point.y = follow(this.previous, base + 1, point.y, alpha);
      point.z = follow(this.previous, base + 2, point.z, alpha);
    }

    // This frame becomes last frame; the one before it becomes the speed window.
    this.older.set(this.raw);
    this.remember(landmarks);
  }

  private remember(landmarks: Landmark[]): void {
    for (let i = 0; i < landmarks.length; i += 1) {
      const point = landmarks[i];
      if (!point) continue;
      const base = i * 3;
      this.raw[base] = point.x;
      this.raw[base + 1] = point.y;
      this.raw[base + 2] = point.z;
    }
  }
}

/**
 * Smooths landmark positions in place, keeping one filter per hand so a hand
 * that leaves and returns starts clean instead of smearing from where it was
 * last seen.
 */
export class LandmarkSmoother {
  private readonly hands = new Map<Handedness, HandFilter>();

  reset(): void {
    this.hands.clear();
  }

  apply(hands: HandSample[], dt: number): void {
    const seen = new Set<Handedness>();

    for (const hand of hands) {
      seen.add(hand.handedness);
      let filter = this.hands.get(hand.handedness);
      if (!filter) {
        filter = new HandFilter(hand.landmarks.length);
        this.hands.set(hand.handedness, filter);
      }
      filter.apply(hand.landmarks, dt);
    }

    for (const side of [...this.hands.keys()]) {
      if (!seen.has(side)) this.hands.delete(side);
    }
  }
}
