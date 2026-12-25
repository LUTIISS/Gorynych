import { describe, expect, it } from "vitest";
import { createFollower } from "./follow";

const HEIGHT = 700;

/** A chat that stands at its end, and somebody in front of it. Nothing here is drawn: `top` and `end` are only counted. */
function openChat({ hasEnd = true, begins = true } = {}) {
  const follower = createFollower(begins, () => hasEnd);
  let time = 10_000;
  let [top, end] = [2000, 2000];
  const sight = () => ({ top, end, height: HEIGHT });
  const settle = (written = 0) => {
    follower.settled(written, time);
    if (follower.goes()) top = end;
    follower.looked(sight());
  };
  follower.looked(sight());

  return {
    goes: follower.goes,
    left: () => end - top,
    /** The page looks again when a hand has come to rest. */
    wait(ms: number) {
      time += ms;
      settle();
    },
    /** So much more is written, or less when something was folded or taken back. */
    writes(pixels = 200) {
      end += pixels;
      settle(pixels);
    },
    /** By the hand of the person, or by the scrollbar, of which nobody hears. */
    scrolls(by: number, how: "wheel" | "scrollbar" = "wheel") {
      if (how === "wheel") follower.pull(by < 0 ? "up" : "down", time);
      top = Math.min(end, top + by);
      follower.moved(sight(), time);
      follower.looked(sight());
    },
    /** The hand moves the chat in the very moment in which more is written. */
    scrollsUnderNewText(by: number, pixels = 200) {
      follower.pull(by < 0 ? "up" : "down", time);
      top += by;
      end += pixels;
      follower.moved(sight(), time);
      settle(pixels);
    },
    /** Something is shorter for a moment and longer again, and the browser tells about its own step only then. */
    flickers() {
      top -= 300;
      end += 200;
      follower.moved(sight(), time);
      settle(200);
    },
    opens(line: { open: boolean }, pixels = 400) {
      line.open = true;
      follower.rest(() => line.open, time);
      end += pixels;
      settle();
    },
    folds(line: { open: boolean }, pixels = 400) {
      line.open = false;
      end -= pixels;
      top = Math.min(top, end);
      settle();
    },
    isLedTo(place: { there: boolean }, left: number) {
      top = end - left;
      follower.led(sight(), () => place.there, time);
    },
    touches: () => follower.touch(time),
    goesElsewhere: () => follower.leaves(),
    comesBack() {
      settle();
      follower.comesBack(time);
    },
    says: () => {
      follower.go();
      settle();
    },
  };
}

describe("a chat goes with its end", () => {
  it("until the person scrolls up, with whatever they do it", () => {
    for (const how of ["wheel", "scrollbar"] as const) {
      const chat = openChat();
      chat.writes();
      expect(chat.left()).toBe(0);
      chat.scrolls(-300, how);
      chat.wait(60_000);
      chat.writes(1500);
      expect(chat.goes(), how).toBe(false);
      expect(chat.left(), how).toBe(1800);
    }
  });

  it("and does not take a step of the browser for one of the person", () => {
    const chat = openChat();
    // Somebody has just pressed something, and that is no scroll.
    chat.touches();
    chat.flickers();
    expect(chat.goes()).toBe(true);
    chat.scrollsUnderNewText(-100);
    expect(chat.goes()).toBe(false);
  });

  it("also when a hand has only trembled there, while text was pouring in", () => {
    const chat = openChat();
    chat.scrolls(-6);
    for (let piece = 0; piece < 5; piece += 1) {
      chat.wait(100);
      chat.writes(80);
    }
    expect(chat.goes()).toBe(false);
    chat.scrolls(4);
    chat.wait(700);
    expect(chat.left()).toBe(0);

    // The last words of an answer: nothing comes after them.
    const last = openChat();
    last.scrolls(-6);
    last.writes(80);
    last.wait(600);
    expect(last.goes()).toBe(false);
    last.wait(100);
    expect(last.left()).toBe(0);

    // Where nothing was written nothing is put straight either.
    const still = openChat();
    still.scrolls(-20);
    still.wait(60_000);
    expect(still.left()).toBe(20);
  });

  it("again when the person is back near the end, or has said something", () => {
    const back = openChat();
    back.scrolls(-900);
    back.scrolls(600);
    expect(back.goes()).toBe(false);
    back.scrolls(280);
    expect(back.goes()).toBe(true);

    const said = openChat();
    said.scrolls(-900);
    said.says();
    said.writes();
    expect(said.left()).toBe(0);
  });

  it("only when its end is drawn", () => {
    const chat = openChat({ hasEnd: false, begins: false });
    chat.scrolls(-900);
    chat.scrolls(900);
    expect(chat.goes()).toBe(false);
    chat.goesElsewhere();
    chat.writes();
    expect(chat.goes()).toBe(false);
  });
});

describe("whoever goes to another window", () => {
  it("finds the newest in sight when they were within a screen of the end", () => {
    const chat = openChat();
    chat.scrolls(-500);
    // Much was written since. It does not count: nobody has gone away from it.
    chat.writes(3000);
    chat.goesElsewhere();
    expect(chat.left()).toBe(3500);
    chat.comesBack();
    expect(chat.left()).toBe(0);
  });

  it("finds everything as it was when nothing new has come", () => {
    const chat = openChat();
    // What was new before they were at the end is not new now, nor is a chat that has become shorter.
    chat.scrolls(-500);
    chat.writes();
    chat.says();
    chat.scrolls(-600);
    chat.writes(-100);
    chat.goesElsewhere();
    chat.wait(60_000);
    chat.comesBack();
    expect(chat.left()).toBe(500);
    // They read on there. What comes later does not take it away.
    chat.wait(6000);
    chat.writes();
    expect(chat.goes()).toBe(false);
  });

  it("finds it also when it comes a moment after them, because a covered page has slept", () => {
    const chat = openChat();
    chat.scrolls(-500);
    chat.goesElsewhere();
    chat.wait(60_000);
    chat.comesBack();
    chat.wait(3000);
    chat.writes();
    expect(chat.left()).toBe(0);
  });

  it("keeps the place when they were reading far above", () => {
    const above = openChat();
    above.scrolls(-HEIGHT - 1);
    above.goesElsewhere();
    above.writes();
    expect(above.goes()).toBe(false);

    // Down again after what was written meanwhile, with more than a screen still to come.
    const onward = openChat();
    onward.scrolls(-300);
    onward.writes(2000);
    onward.scrolls(400);
    onward.goesElsewhere();
    onward.writes();
    expect(onward.goes()).toBe(false);
  });

  it("is here as soon as they scroll, whatever window has the focus", () => {
    for (const [by, how] of [[-100, "wheel"], [100, "wheel"], [-100, "scrollbar"]] as const) {
      const chat = openChat();
      chat.scrolls(-400);
      chat.goesElsewhere();
      chat.scrolls(by, how);
      chat.writes();
      expect(chat.goes(), `${how} ${by}`).toBe(false);
    }
  });
});

describe("what was opened at the end", () => {
  it("does not run away under the hand, and the chat goes on when it is folded", () => {
    const chat = openChat();
    const line = { open: false };
    chat.opens(line);
    chat.writes(100);
    expect(chat.left()).toBe(500);
    chat.folds(line);
    expect(chat.goes()).toBe(true);
    expect(chat.left()).toBe(0);
  });

  it("holds the chat for a while after the last touch, and not for ever", () => {
    const chat = openChat();
    chat.opens({ open: false });
    chat.wait(14_000);
    chat.touches();
    chat.wait(14_000);
    chat.writes(100);
    expect(chat.goes()).toBe(false);
    chat.wait(1000);
    expect(chat.goes(), "nothing is written").toBe(false);
    chat.writes(100);
    expect(chat.left()).toBe(0);
  });

  it("holds nobody who has gone to another window", () => {
    const chat = openChat();
    chat.opens({ open: false }, 2 * HEIGHT);
    chat.goesElsewhere();
    chat.writes(100);
    expect(chat.left()).toBe(0);
  });

  it("changes nothing for whoever reads above", () => {
    const chat = openChat();
    chat.scrolls(-1000);
    const line = { open: false };
    chat.opens(line);
    chat.folds(line);
    chat.writes();
    expect(chat.goes()).toBe(false);
  });
});

describe("whoever was led to a place in the chat", () => {
  it("stays there when it is above", () => {
    const chat = openChat({ begins: false });
    chat.isLedTo({ there: true }, 900);
    chat.wait(60_000);
    chat.writes();
    expect(chat.goes()).toBe(false);
  });

  it("goes on with the chat when it is the end: once it is gone, like an ask that was answered, or was looked at", () => {
    const ask = { there: true };
    const asked = openChat({ begins: false });
    asked.isLedTo(ask, 0);
    asked.writes();
    expect(asked.goes()).toBe(false);
    ask.there = false;
    asked.writes();
    expect(asked.left()).toBe(0);

    const found = openChat({ begins: false });
    found.isLedTo({ there: true }, 20);
    found.wait(15_000);
    found.writes();
    expect(found.left()).toBe(0);
  });
});
