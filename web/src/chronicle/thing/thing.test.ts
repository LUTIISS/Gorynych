import { describe, expect, it } from "vitest";
import { type Home, meets, type Panel, seenAt, sightOf, standOf } from "./eye";
import { coloring, STEPS } from "./icing";
import { beginning, bite, goHome, isMoving, type Pose, release, sideOf, sizeOf, speedOf, step, turnOver } from "./pose";
import { SUN } from "./room";

/** Runs until it lies still, and says how long that took. */
function settle(pose: Pose, isStill = false): number {
  let time = 0;
  while (isMoving(pose) && time < 20) {
    step(pose, 1 / 120, isStill);
    time += 1 / 120;
  }
  return time;
}

describe("a gingerbread in the hand", () => {
  it("comes to lie with its face to the person, and then nothing has to be drawn any more", () => {
    const pose = beginning([0.2, -0.1], false);
    expect(settle(pose)).toBeLessThan(3);
    expect([Math.round(pose.out * 100), sideOf(pose)]).toEqual([100, 0]);
    expect(Math.abs(pose.yaw)).toBeLessThan(0.01);
  });

  it("runs on when it is thrown, and stops on one of its two sides", () => {
    for (const speed of [2, 5, 9, 14, 26, -7, -26]) {
      const pose = beginning([0, 0], false);
      settle(pose);
      pose.isHeld = true;
      release(pose, speed, 1, false);
      const time = settle(pose);
      expect(time, `${speed}`).toBeLessThan(6);
      expect(Math.abs(Math.sin(pose.yaw)), `${speed}`).toBeLessThan(0.01);
      if (Math.abs(speed) > 9) expect(Math.abs(pose.yaw)).toBeGreaterThan(Math.PI - 0.1);
    }
  });

  it("is turned over by a key, also where nothing moves", () => {
    for (const isStill of [false, true]) {
      const pose = beginning([0, 0], isStill);
      settle(pose, isStill);
      turnOver(pose, 1, isStill);
      expect(settle(pose, isStill)).toBeLessThan(isStill ? 0.05 : 3);
      expect(sideOf(pose)).toBe(1);
      turnOver(pose, 1, isStill);
      settle(pose, isStill);
      expect(sideOf(pose)).toBe(0);
    }
  });

  it("goes home with its face up and by the shortest way, however often it was turned", () => {
    const pose = beginning([0, 0], false);
    settle(pose);
    [pose.yaw, pose.rest] = [7 * Math.PI, 7 * Math.PI];
    goHome(pose);
    expect(Math.abs(pose.yaw)).toBeLessThanOrEqual(Math.PI + 1e-9);
    let time = 0;
    for (; pose.out > 0 && time < 5; time += 1 / 120) step(pose, 1 / 120, false);
    expect(time).toBeLessThan(0.8);
    expect(sideOf(pose)).toBe(0);
  });

  it("is bitten at its edge, and has grown again after a moment", () => {
    const pose = beginning([0, 0], true);
    settle(pose, true);
    bite(pose, 0.3, -0.1, () => 0.5);
    const [one] = pose.bites;
    expect(Math.hypot(one!.x, one!.y)).toBeCloseTo(4.55);
    expect(Math.sign(one!.x) === 1 && Math.sign(one!.y) === -1).toBe(true);
    expect(sizeOf(one!)).toBeGreaterThan(1);
    settle(pose, true);
    expect(pose.bites).toEqual([]);
    for (let n = 0; n < 9; n++) bite(pose, 1, n, Math.random);
    expect(pose.bites.length).toBe(4);
  });

  it("is let go with the speed the finger had, and without any when the finger has waited", () => {
    const tracks = [[0, 0, 0], [16, 8, 1], [32, 16, 2]] as const;
    expect(speedOf(tracks, 40)).toEqual([500, 62.5]);
    expect(speedOf(tracks, 200)).toEqual([0, 0]);
    expect(speedOf([], 0)).toEqual([0, 0]);
  });
});

describe("the way from the shelf into the hand and back", () => {
  const panels: Record<string, Panel> = {
    "a wide window": { x: 640, y: 420, wide: 880, high: 576, corner: 16 },
    "a phone": { x: 196, y: 420, wide: 361, high: 433, corner: 16 },
    "a low window": { x: 500, y: 200, wide: 880, high: 256, corner: 16 },
  };
  const home: Home = { x: 212, y: 131, size: 87 };

  it.each(Object.entries(panels))("begins and ends exactly where the flat one lies: %s", (_, panel) => {
    const sight = sightOf(panel);
    const seen = seenAt(standOf({ out: 0, yaw: 0, pitch: 0 }, home, panel, sight), panel, sight);
    expect([seen.x, seen.y, seen.size].map((one) => Math.round(one * 100) / 100)).toEqual([212, 131, 87]);
  });

  it.each(Object.entries(panels))("in the hand it is whole and large: %s", (_, panel) => {
    const sight = sightOf(panel);
    const { x, y, size } = seenAt(standOf({ out: 1, yaw: 0, pitch: 0 }, home, panel, sight), panel, sight);
    expect(x).toBeCloseTo(panel.x);
    expect(Math.abs(y - panel.y) + size).toBeLessThan(panel.high / 2);
    expect(size * 2).toBeGreaterThan(Math.min(panel.wide, panel.high) * 0.55);
    expect(size * 2).toBeLessThan(panel.wide);
  });

  it("its back is read, so it looks more towards the window than its front", () => {
    const panel = panels["a wide window"]!;
    const light = (yaw: number) => {
      const [, , , , , , x = 0, y = 0, z = 0] = standOf({ out: 1, yaw, pitch: 0 }, home, panel, sightOf(panel)).turn;
      return (yaw === 0 ? 1 : -1) * (x * SUN[0] + y * SUN[1] + z * SUN[2]);
    };
    expect(light(0)).toBeGreaterThan(0.3);
    expect(light(Math.PI)).toBeGreaterThan(light(0) + 0.2);
  });

  it("a finger finds it where it is seen, on both of its sides", () => {
    const panel = panels["a wide window"]!;
    const sight = sightOf(panel);
    for (const yaw of [0, Math.PI]) {
      const stand = standOf({ out: 1, yaw, pitch: 0 }, home, panel, sight);
      const { x, y, size } = seenAt(stand, panel, sight);
      const touch = (part: number) => meets(x + size * part, y, stand, panel, sight);
      expect([touch(0).isOn, touch(0.9).isOn, touch(1.3).isOn], `${yaw}`).toEqual([true, true, false]);
      expect(Math.hypot(touch(0).x, touch(0).y), `${yaw}`).toBeLessThan(0.3);
      // To the right on the front is to the left on the back.
      expect(Math.sign(touch(0.5).x), `${yaw}`).toBe(yaw === 0 ? 1 : -1);
    }
  });
});

describe("the colour of the icing", () => {
  /** What the film does to light, as every film does it: a little less than all of it. */
  const toned = (light: number) => 255 * Math.min(1, light ** (1 / 2.2) * 0.9);
  const film = new Uint8Array(STEPS ** 3 * 4);
  const tone = (one: number) => Math.round(toned(2 ** ((one / (STEPS - 1)) * 16.5 - 10)));
  for (let at = 0, blue = 0; blue < STEPS; blue++) {
    for (let green = 0; green < STEPS; green++) {
      for (let red = 0; red < STEPS; red++, at += 4) film.set([tone(red), tone(green), tone(blue), 255], at);
    }
  }

  it("is found so that the film shows the one that was drawn", () => {
    const sugar = coloring(film);
    // The same light as in icing.ts falls on it.
    const seen = sugar("#c43a22").map((one, channel) => toned(one ** 2.2 * [1.7338, 1.5652, 1.3277][channel]! + 0.012));
    for (const [channel, wanted] of [0xc4, 0x3a, 0x22].entries()) expect(Math.abs(seen[channel]! - wanted), `${channel}`).toBeLessThan(9);
  });

  it("is no brighter than sugar can be", () => {
    for (const one of coloring(film)("#ffffff")) expect(one).toBeLessThanOrEqual(0.97);
  });
});
