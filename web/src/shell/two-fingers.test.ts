import { describe, expect, it } from "vitest";
import { FAR, Movement, QUIET, type Way } from "./two-fingers";

/** A movement as a trackpad tells it: a piece every sixteen milliseconds. */
function hand(movement: Movement, isTheirs: (way: Way) => boolean = () => false) {
  let at = 1000;
  return (pieces: readonly (readonly [aside: number, down?: number])[], rest = 16) => {
    at += rest - 16;
    return pieces.flatMap(([aside, down = 0]) => {
      at += 16;
      return movement.take(aside, down, at, isTheirs).goes ?? [];
    });
  };
}
const many = (count: number, aside: number, down = 0) => Array.from({ length: count }, () => [aside, down] as const);

describe("two fingers to the side", () => {
  it("lead back and forward, once for each movement however long it rolls on", () => {
    const move = hand(new Movement());
    expect(move([...many(8, -30), ...many(40, -12), ...many(40, -2)])).toEqual(["back"]);
    expect(move(many(20, 25), QUIET + 50)).toEqual(["forward"]);
  });

  it("lead nowhere before they have gone far enough, and when they turn round", () => {
    const move = hand(new Movement());
    expect(move(many(4, -(FAR / 5)))).toEqual([]);
    expect(move([...many(4, -30), ...many(6, 30)], QUIET + 50)).toEqual([]);
  });

  it("are heard again at once when somebody pushes anew while it still rolls", () => {
    const move = hand(new Movement());
    expect(move([...many(8, -30), ...many(10, -6), ...many(8, -30)])).toEqual(["back", "back"]);
  });

  it("only scroll when they have begun with that, also when they go to the side later", () => {
    const move = hand(new Movement());
    expect(move([...many(5, -3, 20), ...many(20, -40)])).toEqual([]);
    expect(move(many(10, -30, 25), QUIET + 50)).toEqual([]);
  });

  it("belong to whatever moves to the side under them, and that is asked once", () => {
    const asked: Way[] = [];
    const move = hand(new Movement(), (way) => asked.push(way) > 0);
    expect(move(many(20, -40))).toEqual([]);
    expect(asked).toEqual(["back"]);
  });
});
