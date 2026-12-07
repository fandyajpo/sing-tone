import type { FingerClassifier, FingerReadings } from "./finger-classifier";
import { consumeRecalibrationRequest, publishFingerDebug } from "./finger-debug";
import { FINGER_NAMES } from "../types/hand";
import type { HandSample } from "../types/hand";

/** Below this detection score a hand is ignored entirely. */
const MIN_HAND_CONFIDENCE = 0.35;
/** Development overlay refresh; it is a display, not part of the pipeline. */
const DEBUG_INTERVAL_MS = 90;

export interface HandFeel {
  sensitivity: number;
  smoothing: number;
}

export interface HandReadings {
  leftHand: HandSample | null;
  rightHand: HandSample | null;
  leftReadings: FingerReadings;
  rightReadings: FingerReadings;
}

function handOf(hands: readonly HandSample[], side: "left" | "right"): HandSample | null {
  const match = hands.find((hand) => hand.handedness === side);
  if (!match) return null;
  if (match.score > 0 && match.score < MIN_HAND_CONFIDENCE) return null;
  return match;
}

/**
 * The one classification pass both instruments share: pick the two hands, apply
 * the performer's sensitivity, honour calibration requests, and run the
 * temporal finger recognizer once per hand.
 *
 * Pitch mode and chord mode read the same evidence here; only the mapping from
 * those readings to sound differs, which is the part each hook owns.
 */
export class HandReader {
  private readonly left: FingerClassifier;
  private readonly right: FingerClassifier;
  private lastDebug = 0;

  constructor(left: FingerClassifier, right: FingerClassifier) {
    this.left = left;
    this.right = right;
  }

  read(
    hands: readonly HandSample[],
    aspect: number,
    clock: number,
    feel: HandFeel,
  ): HandReadings {
    const leftHand = handOf(hands, "left");
    const rightHand = handOf(hands, "right");

    this.left.configure(feel.sensitivity, feel.smoothing);
    this.right.configure(feel.sensitivity, feel.smoothing);
    if (consumeRecalibrationRequest()) {
      this.left.recalibrate();
      this.right.recalibrate();
    }

    const leftReadings = this.left.update(leftHand, aspect, clock);
    const rightReadings = this.right.update(rightHand, aspect, clock);

    const now = performance.now();
    if (import.meta.env.DEV && now - this.lastDebug >= DEBUG_INTERVAL_MS) {
      this.lastDebug = now;
      publishFingerDebug(
        [
          {
            hand: "left",
            present: leftHand !== null,
            profileSamples: this.left.profileSamples,
            readings: FINGER_NAMES.map((finger) => leftReadings[finger]),
          },
          {
            hand: "right",
            present: rightHand !== null,
            profileSamples: this.right.profileSamples,
            readings: FINGER_NAMES.map((finger) => rightReadings[finger]),
          },
        ],
        now,
      );
    }

    return { leftHand, rightHand, leftReadings, rightReadings };
  }
}
