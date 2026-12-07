import type { HandFrame, HandSample } from "../types/hand";

/**
 * Runs recognition once per *detection* rather than once per display frame.
 *
 * Both instruments draw at requestAnimationFrame rate but receive landmarks at
 * the tracker's rate (20–30 Hz). Feeding the same detection to the recognisers
 * again cannot change their verdict; it only inflates per-finger activation
 * counters, advances confidence and jitter estimates at the wrong rate, and
 * reports a movement speed divided by an interval that contained no new
 * position. This gate is the one place that decision is made for the app.
 */

/** A feed older than this is treated as no hands at all. */
export const MAX_FRAME_GAP_MS = 340;

/** Longest step a state machine may take in one detection. */
const MAX_DT = 0.06;
const MIN_DT = 0.001;
/** Step assumed for the very first detection after a reset. */
const FIRST_DT = 1 / 30;

/** No detection has been analysed yet (or the feed went stale). */
const NO_FRAME = -1;

export interface Detection {
  /** Detections for this pass; empty when the feed went stale. */
  hands: HandSample[];
  frame: HandFrame;
  /** Detection start time, the clock every state machine should use. */
  clock: number;
  /** Seconds since the previous analysed detection. */
  dt: number;
  /** False when this pass exists only to release what is sounding. */
  fresh: boolean;
}

export class DetectionGate {
  private lastStamp = NO_FRAME;
  private lastClock = 0;

  /**
   * Returns the analysis this display frame should run, or null when the
   * landmark data is one already processed and only drawing is needed.
   */
  next(frame: HandFrame, now: number): Detection | null {
    const fresh = frame.timestamp > 0 && now - frame.timestamp < MAX_FRAME_GAP_MS;
    const stamp = fresh ? frame.timestamp : NO_FRAME;
    if (stamp === this.lastStamp) return null;

    const clock = fresh ? frame.timestamp : now;
    const dt =
      this.lastClock > 0
        ? Math.min(MAX_DT, Math.max(MIN_DT, (clock - this.lastClock) / 1000))
        : FIRST_DT;

    this.lastClock = clock;
    this.lastStamp = stamp;
    return { hands: fresh ? frame.hands : [], frame, clock, dt, fresh };
  }

  reset(): void {
    this.lastStamp = NO_FRAME;
    this.lastClock = 0;
  }
}
