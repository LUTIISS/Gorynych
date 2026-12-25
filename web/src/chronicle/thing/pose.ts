/*
 * How a gingerbread moves: out of its place on the shelf into the hand, around while it is turned, and home again. Only numbers, no pictures, so that it can
 * be tried without a browser. Centimetres, seconds, and radians.
 */

export interface Bite {
  x: number;
  y: number;
  size: number;
  /** No two are alike. */
  seed: number;
  /** How long ago. */
  age: number;
}

export interface Pose {
  /** 0: it lies in its place on the page. 1: somebody holds it. */
  out: number;
  /** Where it is on its way to. */
  goal: 0 | 1;
  outSpeed: number;
  yaw: number;
  pitch: number;
  yawSpeed: number;
  pitchSpeed: number;
  /** The side it swings to. Nothing while it still runs. */
  rest?: number;
  isHeld: boolean;
  /** An arrow key is down: to the left or to the right. */
  push: -1 | 0 | 1;
  bites: Bite[];
}

/** A bite stays for a moment, and then it has grown again. A head does the same. */
const STAYS = 1.9;
const GROWS = 1.4;
/** Faster than this it runs on, slower it swings to its nearest side. */
const RUNS = 3.4;
const TURN = Math.PI;

export const beginning = (lean: readonly [yaw: number, pitch: number], isStill: boolean): Pose => ({
  out: isStill ? 1 : 0.002,
  goal: 1,
  outSpeed: 0,
  yaw: lean[0],
  pitch: lean[1],
  // Taken from the shelf it turns a little and shows that it is thick.
  yawSpeed: isStill ? 0 : -3.3,
  pitchSpeed: isStill ? 0 : 1.2,
  rest: 0,
  isHeld: false,
  push: 0,
  bites: [],
});

/** 1 is the back. */
export const sideOf = ({ yaw }: Pose): 0 | 1 => (Math.abs(Math.round(yaw / TURN)) % 2 === 1 ? 1 : 0);

const smooth = (value: number) => {
  const part = Math.min(1, Math.max(0, value));
  return part * part * (3 - 2 * part);
};
export const sizeOf = ({ size, age }: Bite) => size * (1 - smooth((age - STAYS) / GROWS));

/** What has happened after so many seconds, which are few. */
export function step(pose: Pose, time: number, isStill: boolean): void {
  if (isStill) {
    pose.out = pose.goal;
  } else {
    // Like something that is thrown to you, and home a little faster.
    const [pull, brake] = pose.goal ? [58, 13.5] : [130, 21];
    pose.outSpeed += ((pose.goal - pose.out) * pull - pose.outSpeed * brake) * time;
    pose.out += pose.outSpeed * time;
    if (!pose.goal && pose.out < 0.008) [pose.out, pose.outSpeed] = [0, 0];
  }
  if (pose.push) {
    pose.yawSpeed += (pose.push * 3.6 - pose.yawSpeed) * Math.min(1, time * 9);
    pose.yaw += pose.yawSpeed * time;
    pose.rest = undefined;
  } else if (!pose.isHeld) {
    comeToRest(pose, time, isStill);
  }
  for (const bite of pose.bites) bite.age += time;
  pose.bites = pose.bites.filter(({ age }) => age < STAYS + GROWS);
}

function comeToRest(pose: Pose, time: number, isStill: boolean) {
  if (isStill) {
    pose.rest ??= Math.round(pose.yaw / TURN) * TURN;
    [pose.yaw, pose.pitch, pose.yawSpeed, pose.pitchSpeed] = [pose.rest, 0, 0, 0];
    return;
  }
  // Once it knows where it goes the pull may make it as fast as it likes.
  if (pose.rest === undefined && Math.abs(pose.yawSpeed) > RUNS && pose.goal) {
    pose.yawSpeed *= Math.exp(-1.35 * time);
  } else {
    pose.rest ??= Math.round((pose.yaw + pose.yawSpeed * 0.24) / TURN) * TURN;
    pose.yawSpeed += ((pose.rest - pose.yaw) * 30 - pose.yawSpeed * 6.2) * time;
  }
  pose.yaw += pose.yawSpeed * time;
  pose.pitchSpeed += (-pose.pitch * 34 - pose.pitchSpeed * 6.4) * time;
  pose.pitch += pose.pitchSpeed * time;
}

/** Nothing has to be drawn when this is false. */
export const isMoving = (pose: Pose): boolean =>
  pose.isHeld ||
  pose.push !== 0 ||
  pose.bites.length > 0 ||
  pose.rest === undefined ||
  Math.abs(pose.goal - pose.out) > 0.0006 ||
  Math.abs(pose.outSpeed) > 0.003 ||
  Math.abs(pose.yaw - pose.rest) > 0.0012 ||
  Math.abs(pose.yawSpeed) > 0.004 ||
  Math.abs(pose.pitch) > 0.0012 ||
  Math.abs(pose.pitchSpeed) > 0.004;

export function release(pose: Pose, yawSpeed: number, pitchSpeed: number, isStill: boolean): void {
  const within = (value: number, most: number) => (isStill ? 0 : Math.max(-most, Math.min(most, value)));
  Object.assign(pose, { isHeld: false, yawSpeed: within(yawSpeed, 26), pitchSpeed: within(pitchSpeed, 9), rest: undefined });
}

export function turnOver(pose: Pose, way: 1 | -1, isStill: boolean): void {
  pose.rest = Math.round(pose.yaw / TURN + way) * TURN;
  pose.yawSpeed = isStill ? 0 : way;
}

/** Home with its face up, by the shortest way. */
export function goHome(pose: Pose): void {
  pose.yaw -= Math.round(pose.yaw / (2 * TURN)) * 2 * TURN;
  Object.assign(pose, { goal: 0, isHeld: false, push: 0, rest: 0, yawSpeed: pose.yawSpeed * 0.2, bites: [] });
}

/** At its edge, wherever somebody has touched it: nobody bites into the middle. */
export function bite(pose: Pose, x: number, y: number, chance: () => number): void {
  const far = Math.hypot(x, y) || 1;
  const out = Math.max(far, 4.55);
  const one: Bite = { x: (x / far) * out, y: (y / far) * out, size: 1.45 + chance() * 0.3, seed: chance() * 6, age: 0 };
  pose.bites = [...pose.bites, one].slice(-4);
}

/** Where a finger was, and when. */
export type Track = readonly [time: number, x: number, y: number];
/** Whoever waits so long before letting go has put it down. */
const PUT_DOWN = 90;

/** How fast it was going when it was let go, in points a second. */
export function speedOf(tracks: readonly Track[], now: number): readonly [x: number, y: number] {
  const [first, last] = [tracks[0], tracks.at(-1)];
  if (!first || !last || now - last[0] > PUT_DOWN) return [0, 0];
  const seconds = Math.max(16, last[0] - first[0]) / 1000;
  return [(last[1] - first[1]) / seconds, (last[2] - first[2]) / seconds];
}
