/**
 * Engine checks for the parts of the pipeline that sit *around* the finger
 * classifier: hand identity and landmark smoothing.
 *
 *   node_modules/.bin/esbuild scripts/engine-check.ts --bundle --format=esm \
 *     --platform=node --outfile=/tmp/engine-check.mjs && node /tmp/engine-check.mjs
 */
import { HandIdentityTracker } from "../src/lib/hand-identity";
import { LandmarkSmoother } from "../src/lib/landmark-smoother";
import type { HandSample, Landmark } from "../src/types/hand";

let checks = 0;
let failures = 0;

function check(label: string, condition: boolean, detail = ""): void {
  checks += 1;
  if (condition) return;
  failures += 1;
  console.error(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`);
}

type Side = "left" | "right";

function hand(handedness: Side, wristX: number, wristY = 0.55, score = 0.96): HandSample {
  const landmarks: Landmark[] = [];
  for (let i = 0; i < 21; i += 1) {
    landmarks.push({ x: wristX + i * 0.002, y: wristY - i * 0.001, z: 0 });
  }
  landmarks[0] = { x: wristX, y: wristY, z: 0 };
  return { handedness, score, landmarks };
}

function sideOf(sample: HandSample | undefined): Side | "missing" {
  return sample ? (sample.handedness as Side) : "missing";
}

console.log("1. identity survives a handedness label flip");
{
  const tracker = new HandIdentityTracker();
  const first = tracker.assign([hand("right", 0.3)], 1000);
  check("first frame keeps the reported label", sideOf(first[0]) === "right", sideOf(first[0]));

  const flipped = tracker.assign([hand("left", 0.305)], 1033);
  check(
    "same wrist position keeps the same hand",
    sideOf(flipped[0]) === "right",
    `got ${sideOf(flipped[0])}`,
  );
}

console.log("2. crossing hands keep their identities");
{
  const tracker = new HandIdentityTracker();
  tracker.assign([hand("left", 0.25), hand("right", 0.75)], 1000);
  const crossed = tracker.assign([hand("right", 0.28), hand("left", 0.72)], 1033);
  check("hand near the old left position stays left", sideOf(crossed[0]) === "left", sideOf(crossed[0]));
  check("hand near the old right position stays right", sideOf(crossed[1]) === "right", sideOf(crossed[1]));
}

console.log("3. two hands never share one identity");
{
  const tracker = new HandIdentityTracker();
  const both = tracker.assign([hand("left", 0.3), hand("left", 0.7)], 1000);
  check("first detection takes its label", sideOf(both[0]) === "left", sideOf(both[0]));
  check("second detection takes the free side", sideOf(both[1]) === "right", sideOf(both[1]));
  check("identities are unique", both[0]?.handedness !== both[1]?.handedness);

  const trackers = new HandIdentityTracker();
  const stacked = trackers.assign([hand("right", 0.5), hand("right", 0.5)], 1000);
  check("even co-located hands stay distinct", stacked[0]?.handedness !== stacked[1]?.handedness);
}

console.log("4. a hand missing for a while is not stolen on return");
{
  const tracker = new HandIdentityTracker();
  tracker.assign([hand("right", 0.2)], 1000);
  const returned = tracker.assign([hand("left", 0.85)], 2000);
  check("stale position is forgotten", sideOf(returned[0]) === "left", sideOf(returned[0]));
}

console.log("5. a lone hand adopts a sustained label");
{
  const tracker = new HandIdentityTracker();
  tracker.assign([hand("right", 0.3)], 1000);
  let kept = "";
  for (let frame = 1; frame <= 5; frame += 1) {
    kept = sideOf(tracker.assign([hand("left", 0.3)], 1000 + frame * 33)[0]);
  }
  check("five disagreeing frames keep the identity", kept === "right", kept);

  const adopted = tracker.assign([hand("left", 0.3)], 1000 + 6 * 33);
  check("the sixth frame adopts the label", sideOf(adopted[0]) === "left", sideOf(adopted[0]));

  const stable = tracker.assign([hand("left", 0.305)], 1000 + 7 * 33);
  check("the correction sticks", sideOf(stable[0]) === "left", sideOf(stable[0]));

  // An alternating label is noise, not evidence: the streak resets on every
  // agreeing frame, so a flapping hand is never re-labelled.
  const flapping = new HandIdentityTracker();
  flapping.assign([hand("right", 0.3)], 1000);
  let flapSide = "";
  for (let frame = 1; frame <= 10; frame += 1) {
    const label = frame % 2 === 0 ? "left" : "right";
    flapSide = sideOf(flapping.assign([hand(label, 0.3)], 1000 + frame * 33)[0]);
  }
  check("an alternating label never relabels", flapSide === "right", flapSide);

  // After one correction the tracker cools down: a hand whose label keeps
  // contradicting itself cannot flip roles every few frames.
  let afterRelabel = "";
  for (let frame = 8; frame <= 14; frame += 1) {
    afterRelabel = sideOf(tracker.assign([hand("right", 0.3)], 1000 + frame * 33)[0]);
  }
  check("a correction cannot repeat inside the cooldown", afterRelabel === "left", afterRelabel);
}

console.log("6. crossed labels with two hands never relabel");
{
  const tracker = new HandIdentityTracker();
  tracker.assign([hand("left", 0.2), hand("right", 0.8)], 1000);
  let ok = true;
  for (let frame = 1; frame <= 10; frame += 1) {
    const out = tracker.assign(
      [hand("right", 0.2 + frame * 0.02), hand("left", 0.8 - frame * 0.02)],
      1000 + frame * 33,
    );
    if (sideOf(out[0]) !== "left" || sideOf(out[1]) !== "right") ok = false;
  }
  check("identity follows position, not labels", ok);
}

console.log("7. landmark smoothing removes jitter without adding lag");
{
  const cleanY = 0.55 - 8 * 0.001;
  const jittered = (frame: number): HandSample => {
    const base = hand("right", 0.5);
    base.landmarks = base.landmarks.map((point, index) => ({
      x: point.x + Math.sin(frame * 1.7 + index * 2.3) * 0.0008,
      y: point.y + Math.cos(frame * 2.3 + index * 1.9) * 0.0016,
      z: point.z,
    }));
    return base;
  };

  const smoother = new LandmarkSmoother();
  let rawError = 0;
  let smoothedError = 0;
  for (let frame = 0; frame < 90; frame += 1) {
    const sample = jittered(frame);
    const raw = sample.landmarks[8]?.y ?? cleanY;
    smoother.apply([sample], 1 / 30);
    const smoothed = sample.landmarks[8]?.y ?? cleanY;
    if (frame >= 45) {
      rawError += Math.abs(raw - cleanY);
      smoothedError += Math.abs(smoothed - cleanY);
    }
  }
  check(
    "resting jitter is reduced",
    smoothedError < rawError * 0.75,
    `raw ${rawError.toFixed(4)} vs smoothed ${smoothedError.toFixed(4)}`,
  );

  const moving = new LandmarkSmoother();
  let lag = 0;
  for (let frame = 0; frame < 60; frame += 1) {
    const sample = hand("right", 0.2 + frame * 0.01);
    const target = sample.landmarks[8]?.x ?? 0;
    moving.apply([sample], 1 / 30);
    const output = sample.landmarks[8]?.x ?? 0;
    if (frame >= 10) lag = Math.max(lag, Math.abs(output - target));
  }
  check("a fast slide passes through", lag < 0.006, `max lag ${lag.toFixed(4)} frame widths`);
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures > 0) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
