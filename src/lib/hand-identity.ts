import type { Handedness, HandSample } from "../types/hand";

/**
 * Keeps each tracked hand on a stable identity.
 *
 * MediaPipe labels handedness per frame, and that label can flip: two hands
 * crossing the midline, a hand seen from an unusual angle, or a hand that
 * appears where the other one just left. Every consumer here keys its state —
 * classifiers, landmark filters, pitch voices, chord hands — on that label, so
 * one flipped frame can hand the right hand's landmarks to the left
 * recognizer and swap two sounding voices.
 *
 * Identity is therefore settled by continuity first: the detection nearest to
 * where a hand was last seen keeps that hand's label. The reported label is
 * only a tiebreaker, worth a few centimetres of wrist travel, and it decides
 * outright when there is no recent position to compare against.
 *
 * Continuity cannot settle a *lone* hand. With no second hand to disambiguate,
 * memory would hold an identity forever even after the label disagreed for the
 * whole session — which is how a one-handed chord performer could swap hands at
 * the same spot and stay on the other hand's role. So a hand that is alone and
 * labelled the same way for several consecutive frames wins over the memory.
 * With both hands present, disagreement is expected while they cross and no
 * correction happens.
 */

const SIDES: readonly Handedness[] = ["left", "right"];

interface Track {
  x: number;
  y: number;
  at: number;
}

/** Wrist travel, in frame widths, that still counts as the same hand. */
const MATCH_DISTANCE = 0.18;
/** Extra allowance per second of missed detections, capped below. */
const DRIFT_PER_SECOND = 0.9;
const MAX_DRIFT = 0.12;
/** How long a side keeps its last position after its hand disappears. */
const MEMORY_MS = 600;
/** How much wrist travel a matching handedness label is worth. */
const LABEL_BONUS = 0.05;
/** Consecutive disagreeing frames before a lone hand is re-labelled. */
const SINGLE_HAND_RELABEL_FRAMES = 6;
/** Minimum gap between corrections, so an ambiguous hand cannot flip roles. */
const RELABEL_COOLDOWN_MS = 900;

function wristOf(hand: HandSample): { x: number; y: number } {
  const point = hand.landmarks[0];
  return point ? { x: point.x, y: point.y } : { x: 0.5, y: 0.5 };
}

export class HandIdentityTracker {
  private readonly tracks = new Map<Handedness, Track>();
  /** Consecutive frames where the only hand's label disagreed with its track. */
  private readonly disagreements = new Map<Handedness, number>();
  private lastRelabelAt = Number.NEGATIVE_INFINITY;

  reset(): void {
    this.tracks.clear();
    this.disagreements.clear();
    this.lastRelabelAt = Number.NEGATIVE_INFINITY;
  }

  /**
   * Returns the same detections carrying a coherent identity. Labels never
   * repeat inside one frame, so no two hands can drive the same voice set.
   */
  assign(hands: readonly HandSample[], now: number): HandSample[] {
    this.prune(now);
    if (hands.length === 0) return [];

    const points = hands.map(wristOf);
    const assigned = new Map<number, Handedness>();
    const usedSides = new Set<Handedness>();

    const pairs: Array<{ index: number; side: Handedness; cost: number }> = [];
    for (let index = 0; index < hands.length; index += 1) {
      const hand = hands[index];
      const point = points[index];
      if (!hand || !point) continue;
      for (const side of SIDES) {
        const track = this.tracks.get(side);
        if (!track) continue;
        const drift = Math.min(MAX_DRIFT, ((now - track.at) / 1000) * DRIFT_PER_SECOND);
        const distance = Math.hypot(point.x - track.x, point.y - track.y);
        if (distance > MATCH_DISTANCE + drift) continue;
        pairs.push({
          index,
          side,
          cost: distance - (hand.handedness === side ? LABEL_BONUS : 0),
        });
      }
    }

    // Nearest pair first; each detection and each side is claimed at most once.
    pairs.sort((a, b) => a.cost - b.cost);
    for (const pair of pairs) {
      if (assigned.has(pair.index) || usedSides.has(pair.side)) continue;
      assigned.set(pair.index, pair.side);
      usedSides.add(pair.side);
    }

    for (let index = 0; index < hands.length; index += 1) {
      if (assigned.has(index)) continue;
      const hand = hands[index];
      if (!hand) continue;
      // A hand that is new, or that reappeared too far away to be the old one,
      // takes the side its label asks for unless that side is already busy.
      const side = usedSides.has(hand.handedness)
        ? SIDES.find((candidate) => !usedSides.has(candidate))
        : hand.handedness;
      if (!side) continue;
      assigned.set(index, side);
      usedSides.add(side);
    }

    if (hands.length === 1) this.correctLoneHand(hands[0], assigned, now);
    else this.disagreements.clear();

    const out: HandSample[] = [];
    for (let index = 0; index < hands.length; index += 1) {
      const hand = hands[index];
      const point = points[index];
      const side = assigned.get(index);
      if (!hand || !point || !side) continue;
      this.tracks.set(side, { x: point.x, y: point.y, at: now });
      out.push(hand.handedness === side ? hand : { ...hand, handedness: side });
    }
    return out;
  }

  /**
   * A lone hand's own label eventually outweighs a remembered position: there
   * is no second hand that could make the label ambiguous.
   */
  private correctLoneHand(
    hand: HandSample | undefined,
    assigned: Map<number, Handedness>,
    now: number,
  ): void {
    const side = assigned.get(0);
    if (!hand || !side) return;

    if (hand.handedness === side) {
      this.disagreements.delete(side);
      return;
    }

    const streak = (this.disagreements.get(side) ?? 0) + 1;
    if (
      streak < SINGLE_HAND_RELABEL_FRAMES ||
      now - this.lastRelabelAt < RELABEL_COOLDOWN_MS
    ) {
      this.disagreements.set(side, streak);
      return;
    }

    this.tracks.delete(side);
    this.disagreements.delete(side);
    this.lastRelabelAt = now;
    assigned.set(0, hand.handedness);
  }

  private prune(now: number): void {
    for (const [side, track] of [...this.tracks]) {
      if (now - track.at <= MEMORY_MS) continue;
      this.tracks.delete(side);
      this.disagreements.delete(side);
    }
  }
}
