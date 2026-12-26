import { expect, type Page, test } from "@playwright/test";
import { goByHand, goTo, loaded, moments, stopClock } from "../scenes/film.ts";
import { difference } from "../scenes/pictures.ts";
import { Gaze } from "../src/gaze.ts";
import { moodsOf } from "../src/jokes.ts";
import { type Point, SERIOUS } from "../src/necks.ts";
import { scores } from "../src/scores.ts";
import type { Bar } from "../src/talk.ts";
import { blaze, faces, type Head, open, openByHand } from "./steps.ts";

/** What can be seen of a joke, a picture for each of these milliseconds. */
const STEP = 60;
async function watch(page: Page, lasts: number) {
  const seen: (Awaited<ReturnType<typeof blaze>> & { heads: Head[] })[] = [];
  for (let ms = 0; ms < lasts; ms += STEP) {
    seen.push({ ...(await blaze(page)), heads: await faces(page) });
    await page.clock.runFor(STEP);
  }
  const burns = seen.map(({ flames }) => flames.length > 0);
  const [from, to] = [burns.indexOf(true), burns.lastIndexOf(true)];
  return { seen, isFire: from >= 0, from: from * STEP, burning: (to - from + 1) * STEP, after: seen.slice(to + 1) };
}

test.describe("who looks where", () => {
  const [ROOT, PART] = [500, 2];
  const HEAD: Point = [544, 40];
  /** How one of them stands after so many milliseconds, when the pointer has jumped to the left of it. */
  const looks = (bar: Bar, times: number[], free = 2) => {
    const gaze = new Gaze();
    const at = (time: number) => gaze.of(bar, 1, ROOT, HEAD, PART, free, time);
    at(0);
    gaze.follow([100, 400], 0);
    // It is asked for each picture.
    const all = Array.from({ length: Math.ceil(times.at(-1)! / 16) + 1 }, (_, step) => at(step * 16));
    return times.map((time) => all[Math.floor(time / 16)]!);
  };
  const once = () => test.skip(test.info().project.name !== "chrome", "this needs no browser");

  test("one is quick, one looks with its eye first and turns later, and one is lazy", () => {
    once();
    const times = [100, 700, 1000, 1700];
    expect(looks(0, times).map(({ way }) => way)).toEqual([-1, -1, -1, -1]);
    expect(looks(1, times).map(({ way }) => way)).toEqual([1, 1, -1, -1]);
    expect(looks(2, times).map(({ way }) => way)).toEqual([1, 1, 1, -1]);
    // Its eye is behind it already, and narrow.
    const [doubts, , turned] = looks(1, times);
    expect(doubts!.eye[0]).toBeLessThan(-0.8);
    expect(doubts!.lid).toBeLessThan(0);
    expect(turned!.eye[0]).toBeGreaterThan(0.8);
  });

  test("a head that the scene needs does not look after anybody, and one with a long neck only with its eye", () => {
    once();
    const [busy] = looks(0, [100], 0);
    expect(busy).toEqual({ way: 1, eye: [0, 0], tilt: 0, lid: SERIOUS });
    const [, later] = looks(0, [100, 3000], 1);
    expect(later!.way).toBe(1);
    expect(later!.eye[0]).toBeLessThan(-0.8);
  });

  test("when the pointer rests they lose interest one after another, the lazy one first", () => {
    once();
    const times = Array.from({ length: 100 }, (_, step) => 1700 + step * 60);
    const until = ([0, 1, 2] as const).map((bar) => times.find((_, place) => looks(bar, times)[place]!.eye[0] === 0)!);
    expect(until[2]).toBeLessThan(until[0]!);
    expect(until[0]).toBeLessThan(until[1]!);
    // And then they look the way they did before.
    for (const bar of [0, 1, 2] as const) expect(looks(bar, times).at(-1)!.way).toBe(1);
  });

  test("a finger that scrolls lets them look along with the page", () => {
    once();
    const gaze = new Gaze();
    gaze.along(1, 0);
    expect(gaze.of(0, 1, ROOT, HEAD, PART, 2, 50).eye[1]).toBeGreaterThan(0.5);
    gaze.along(-1, 60);
    expect(gaze.of(0, 1, ROOT, HEAD, PART, 2, 100).eye[1]).toBeLessThan(-0.5);
  });

  test("over the window they turn to the pointer, and it is the scene again that says where they look later", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "a finger is no pointer, see below");
    await openByHand(page);
    const ways = async () => (await faces(page)).map(({ looks }) => looks);
    expect(await ways()).toEqual(["left", "right", "right"]);
    await page.mouse.move(1430, 500);
    await page.clock.runFor(400);
    expect(await ways()).toEqual(["right", "right", "right"]);
    await page.mouse.move(20, 500);
    await page.clock.runFor(400);
    expect(await ways()).toEqual(["left", "right", "right"]);
    await page.clock.runFor(900);
    expect(await ways()).toEqual(["left", "left", "right"]);
    await page.clock.runFor(900);
    expect(await ways()).toEqual(["left", "left", "left"]);
    // Over the phone they are the mark, at once.
    await goByHand(page, 6.9, 250);
    expect(await ways()).toEqual(["left", "right", "right"]);
  });

  test("a finger is looked at where it was, and then they look along with the page", async ({ page, isMobile }) => {
    test.skip(!isMobile);
    await openByHand(page);
    // A finger that scrolls only comes down. Then the browser takes it for itself.
    await page.evaluate(() => {
      const place = { clientX: innerWidth - 12, clientY: innerHeight - 160 };
      document.body.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true, ...place }));
    });
    await page.clock.runFor(400);
    expect((await faces(page))[0]!.looks).toBe("right");
    // While the finger rests two of them could begin to play, and then they do not look after anybody. Whoever reads with the keyboard has peace.
    await page.keyboard.press("Shift");
    // And when it pushes the page up, they look down with it, and the lid goes down as well.
    await page.clock.runFor(9000);
    const [before] = await faces(page);
    await page.evaluate(
      () =>
        new Promise((done) => {
          addEventListener("scroll", done, { once: true });
          scrollTo(0, 60);
        }),
    );
    await page.clock.runFor(300);
    const [after] = await faces(page);
    expect(after!.looks).toBe("left");
    expect(after!.y).toBeGreaterThan(before!.y + 0.5);
    expect(after!.lid).toBeLessThan(before!.lid - 0.12);
  });

  test("whoever writes does not look up for a pointer", async ({ page, isMobile }) => {
    test.skip(isMobile);
    await openByHand(page, 2300);
    await page.mouse.move(1430, 500);
    await page.clock.runFor(300);
    const { y, height } = (await page.locator(".window").boundingBox())!;
    const [first] = await faces(page);
    expect(first!.y, "its head is in the window").toBeGreaterThan(y);
    expect(first!.y).toBeLessThan(y + height);
    expect(first!.looks).toBe("left");
  });
});

test.describe("each joke at its moment, and only once", () => {
  test("a flame takes less than a second, and there is a breath before it", () => {
    test.skip(test.info().project.name !== "chrome", "this needs no browser");
    const room = { other: 60, ahead: 120, above: 40 };
    for (const [name, joke] of Object.entries(scores)) {
      const whole = Array.from({ length: joke.lasts / 10 }, (_, step) => moodsOf(joke, step * 10, [room, room, room]));
      for (const bar of [0, 1, 2] as const) {
        const burns = whole.map((moods) => (moods[bar]?.fire?.[0] ?? 0) > 0);
        const from = burns.indexOf(true);
        if (from < 0) continue;
        expect((burns.lastIndexOf(true) - from + 1) * 10, `${name}, how long`).toBeLessThan(1000);
        const breath = whole.slice(0, from).filter((moods) => (moods[bar]?.cheeks ?? 0) > 0.5).length * 10;
        expect(breath, `${name}, the breath before it`).toBeGreaterThan(150);
      }
    }
  });

  test("work that comes back is roasted: one burns, the other one is black and coughs, and it is not told twice", async ({ page }) => {
    await openByHand(page);
    await goByHand(page, 2.3);
    expect((await blaze(page)).flames).toEqual([]);
    await goByHand(page, 2.58, 0);
    const { isFire, seen, after } = await watch(page, 4200);
    expect(isFire).toBe(true);
    // It comes out of the mouth of the second one, and the first one is in the middle of it. Afterwards that one is black.
    const { flames, heads } = seen.filter(({ flames }) => flames[0]).at(-4)!;
    const [flame, [claude, codex]] = [flames[0]!, heads as [Head, Head]];
    expect(flame.x).toBeLessThan(codex.x);
    expect(Math.abs(flame.y - codex.y)).toBeLessThan(16);
    expect(claude.x).toBeLessThan(flame.x);
    expect(claude.x).toBeGreaterThan(flame.x - flame.wide);
    expect(after[0]!.isSooty).toBe(true);
    expect(after.some(({ smokes }) => smokes)).toBe(true);
    // It goes back to work with the soot on it. Nobody finds it like that in another scene, however fast one gets there.
    expect((await blaze(page)).isSooty).toBe(true);
    for (const moment of [moments.asks, 1.6]) {
      await goByHand(page, moment, 600);
      expect((await blaze(page)).isSooty, `at ${moment}`).toBe(false);
    }
    await goByHand(page, 2.3);
    await goByHand(page, 2.58, 0);
    expect((await watch(page, 2000)).isFire, "the same once more").toBe(false);
  });

  test("whoever stops right after the verdict sees the roast as well, and nobody changes places twice for it", async ({ page }) => {
    await openByHand(page);
    await goByHand(page, 2.2);
    const [works, looksOn] = (await faces(page)).map(({ y }) => y).sort((a, b) => b - a) as [number, number];
    // The page is in the middle of a change here: the second head goes up and the first one goes down.
    await goByHand(page, 2.4, 0);
    expect((await watch(page, 4500)).isFire).toBe(true);
    await page.clock.runFor(1500);
    const [claude, codex] = await faces(page);
    expect(Math.abs(claude!.y - works), "the first one is at work").toBeLessThan(12);
    expect(Math.abs(codex!.y - looksOn), "the second one looks on").toBeLessThan(12);
  });

  test("work that is accepted gets a ring and no fire", async ({ page }) => {
    await openByHand(page);
    await goByHand(page, 2.96, 0);
    const { isFire, seen } = await watch(page, 2000);
    expect(isFire).toBe(false);
    expect(seen.some(({ isRing }) => isRing)).toBe(true);
  });

  test("the breath that is held until the yes is let go with the push", async ({ page }) => {
    await openByHand(page);
    const usual = (await faces(page))[0]!.chin;
    await goByHand(page, moments.asks, 1500);
    expect((await faces(page))[0]!.chin, "it holds it in").toBeGreaterThan(usual + 3);
    await goByHand(page, 6.6, 3000);
    expect((await blaze(page)).flames, "nothing before the yes").toEqual([]);
    await goByHand(page, 6.95, 0);
    const { isFire, seen, after } = await watch(page, 2200);
    expect(isFire).toBe(true);
    const [claude] = await faces(page);
    expect(seen.find(({ flames }) => flames[0])!.flames[0]!.x).toBeLessThan(claude!.x);
    expect(after.some(({ smokes }) => smokes)).toBe(true);
  });

  test("among the limits one blows and nothing comes, and the one that has more left burns", async ({ page }) => {
    await openByHand(page);
    await goByHand(page, 11.9, 1500);
    const [usual] = await faces(page);
    // It is told where the words come to rest, so whoever stops to read them sees it.
    await goByHand(page, 12.05, 0);
    const { seen, from, isFire } = await watch(page, 6200);
    expect(isFire).toBe(true);
    // Its neck has grown to where its second subscription is, and there it hangs its head.
    const [spent] = await faces(page);
    expect(spent!.x).toBeLessThan(usual!.x - 40);
    expect(spent!.lid).toBeLessThan(0);
    // Smoke comes long before the fire does.
    expect(seen.findIndex(({ smokes }) => smokes) * STEP).toBeLessThan(from - 2000);
    const [claude, codex] = await faces(page);
    const flame = seen.find(({ flames }) => flames[0])!.flames[0]!;
    expect(Math.abs(flame.y - codex!.y)).toBeLessThan(Math.abs(flame.y - claude!.y));
    expect(seen.every(({ flames }) => flames.length <= 1)).toBe(true);
  });

  test("whoever flies past sees nothing begin, and can still see it later", async ({ page }) => {
    await openByHand(page);
    await goByHand(page, 2.3);
    await goByHand(page, 2.6, 30);
    // Where one stops now, a joke that has begun would go on.
    await goByHand(page, 3.1, 0);
    expect((await watch(page, 1800)).isFire).toBe(false);
    await goByHand(page, 2.58, 0);
    expect((await watch(page, 1800)).isFire).toBe(true);
  });

  for (const [where, moment] of [["on the first screen", 0], ["in the camp", moments.yours]] as const) {
    test(`the download is saluted ${where}: three flames straight up, and the link still leads there`, async ({ page }) => {
      await openByHand(page);
      if (moment) await goByHand(page, moment, 2500);
      const link = page.locator(".get:visible").nth(moment ? -1 : 0);
      await expect(link).toHaveAttribute("href", /releases\/latest\/download/);
      const went = await link.evaluate((one) => new Promise((done) => {
        // The page must not take the press away from the browser. Only here nothing is really downloaded.
        addEventListener("click", (event) => { done(!event.defaultPrevented); event.preventDefault(); }, { once: true });
        (one as HTMLElement).click();
      }));
      expect(went).toBe(true);
      const { seen, burning } = await watch(page, 2400);
      const all = seen.find(({ flames }) => flames.length === 3);
      expect(all, "all three at once").toBeDefined();
      const tall = seen.flatMap(({ flames }) => flames).filter(({ wide }) => wide > 20);
      expect(tall.some(({ wide, high }) => high > wide * 1.2)).toBe(true);
      expect(burning).toBeLessThan(1200);
      // And they go back to what they did.
      await page.clock.runFor(3000);
      expect((await blaze(page)).flames).toEqual([]);
    });
  }

  /** Presses a head, as with a mouse. And a key afterwards, or two of them could begin to play by themselves while the rest is watched. */
  const press = async (page: Page, { x, y }: Head) => {
    await page.mouse.move(x, y);
    await page.clock.runFor(60);
    await page.mouse.down();
    await page.mouse.up();
    await page.keyboard.press("Shift");
  };

  test("whoever presses a head on the first screen sets it off: the neighbor ducks, comes up black, and answers", async ({ page, isMobile }) => {
    await openByHand(page);
    const before = (await faces(page)) as [Head, Head, Head];
    const edge = (await page.locator(".window").boundingBox())!.y;
    const cursor = () => page.evaluate(() => getComputedStyle(document.documentElement).cursor);
    if (!isMobile) {
      await page.mouse.move(before[1].x, before[1].y);
      expect(await cursor(), "it can be seen that it can be pressed").toBe("pointer");
      await page.mouse.move(before[1].x, before[1].y + 260);
      expect(await cursor()).not.toBe("pointer");
    }
    await press(page, before[0]);
    const { seen } = await watch(page, 5600);
    const at = (from: number, to: number) => seen.slice(Math.round(from / STEP), Math.round(to / STEP));
    const mouths = (from: number, to: number) => at(from, to).flatMap(({ flames }) => flames.map(({ x }) => x));
    // The first one is turned to the second one, and the flame comes out of its mouth.
    expect(mouths(0, 1500).length).toBeGreaterThan(4);
    for (const { heads: [claude], flames } of at(840, 1080)) {
      expect(claude!.looks).toBe("right");
      for (const { x } of flames) expect(x).toBeGreaterThan(claude!.x);
    }
    expect(at(1200, 1600).every(({ heads }) => heads[1]!.y > edge), "the second one is down behind the window").toBe(true);
    expect(at(1200, 1900).some(({ smokes }) => smokes), "and coughs there").toBe(true);
    expect(seen[0]!.isSooty).toBe(false);
    expect(at(1980, 2400).every(({ isSooty, heads }) => isSooty && heads[1]!.y < edge && heads[1]!.looks === "left"), "it comes up black").toBe(true);
    // Now it is the other way round.
    expect(mouths(1500, 2400)).toEqual([]);
    expect(Math.min(...mouths(2400, 3100))).toBeGreaterThan(at(2520, 2580)[0]!.heads[0]!.x);
    expect(at(2800, 3000).every(({ heads }) => heads[0]!.y > edge)).toBe(true);
    expect(mouths(3100, 5600)).toEqual([]);
    expect(seen.every(({ flames }) => flames.length <= 1), "one at a time").toBe(true);
    // In the end nobody has seen anything.
    await page.clock.runFor(6000);
    expect((await blaze(page)).isSooty).toBe(false);
    for (const [bar, { x, y, looks }] of (await faces(page)).entries()) {
      expect(Math.hypot(x - before[bar]!.x, y - before[bar]!.y)).toBeLessThan(3);
      expect(looks).toBe(before[bar]!.looks);
    }
  });

  test("the one in the middle has two neighbors, and takes turns", async ({ page }) => {
    await openByHand(page);
    const ways: string[] = [];
    for (let time = 0; time < 2; time += 1) {
      await press(page, (await faces(page))[1]!);
      await page.clock.runFor(900);
      ways.push((await faces(page))[1]!.looks);
      expect((await blaze(page)).flames).toHaveLength(1);
      await page.clock.runFor(14_000);
    }
    expect(ways).toEqual(["left", "right"]);
  });

  test("a few seconds after they have come up two of them play by themselves, and then they keep the peace for a while", async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => (Math.random = () => 0.4));
    await stopClock(page);
    await page.goto("/");
    await loaded(page);
    const begins: number[] = [];
    let last = -9000;
    for (let ms = 0; ms < 42_000; ms += 200) {
      await page.clock.runFor(200);
      if ((await blaze(page)).flames.length === 0) continue;
      if (ms - last > 5000) begins.push(ms);
      last = ms;
    }
    expect(begins.length).toBeGreaterThan(1);
    expect(begins[0]).toBeGreaterThan(5000);
    expect(begins[0]).toBeLessThan(15_000);
    expect(begins[1]! - begins[0]!).toBeGreaterThan(12_000);
    if (begins[2]) expect(begins[2] - begins[1]!, "and each time for longer").toBeGreaterThan(18_000);
  });

  for (const [who, does] of [
    ["reads with the keyboard", (page: Page) => page.keyboard.press("Tab").then(() => {})],
    ["has gone on to the next scene", (page: Page) => goByHand(page, 1.2, 0)],
  ] as const) {
    test(`nobody plays before somebody who ${who}`, async ({ page }) => {
      await page.addInitScript(() => (Math.random = () => 0.4));
      await stopClock(page);
      await page.goto("/");
      await loaded(page);
      await page.clock.runFor(1500);
      await does(page);
      for (let ms = 0; ms < 24_000; ms += 300) {
        await page.clock.runFor(300);
        expect((await blaze(page)).flames, `after ${ms} ms`).toEqual([]);
      }
    });
  }

  /** Until two of them play by themselves, and the first flame is there. */
  const awaitPlay = async (page: Page) => {
    await page.addInitScript(() => (Math.random = () => 0.4));
    await stopClock(page);
    await page.goto("/");
    await loaded(page);
    for (let ms = 0; ms < 20_000; ms += 100) {
      await page.clock.runFor(100);
      if ((await blaze(page)).flames.length > 0) return;
    }
    throw new Error("nobody has played");
  };
  const scroll = (page: Page, to: number) =>
    page.evaluate((to) => new Promise((heard) => { addEventListener("scroll", heard, { once: true }); scrollTo(0, to); }).then(() => {}), to);

  for (const [what, does] of [["scrolls", (page: Page) => scroll(page, 30)], ["takes the keyboard", (page: Page) => page.keyboard.press("ArrowRight")]] as const) {
    test(`what they have begun by themselves is over as soon as somebody ${what}`, async ({ page }) => {
      await awaitPlay(page);
      await does(page);
      await page.clock.runFor(60);
      const { isFire, seen } = await watch(page, 4500);
      expect(isFire).toBe(false);
      expect(seen.every(({ isSooty }) => !isSooty)).toBe(true);
      const edge = (await page.locator(".window").boundingBox())!.y;
      expect((await faces(page)).every(({ y }) => y < edge), "nobody is left down there").toBe(true);
    });
  }

  test("what one has set off goes on, also when the page moves a little", async ({ page, isMobile }) => {
    test.skip(!isMobile, "beside the window the first scene is over with the first step, and the heads go on with the film");
    await openByHand(page);
    const [claude] = await faces(page);
    await page.mouse.move(claude!.x, claude!.y);
    await page.clock.runFor(60);
    await page.mouse.down();
    await page.mouse.up();
    await page.clock.runFor(500);
    await scroll(page, 30);
    expect((await watch(page, 1500)).isFire).toBe(true);
  });

  test("when there is work to do the play is over", async ({ page }) => {
    await openByHand(page);
    await press(page, (await faces(page))[0]!);
    await page.clock.runFor(500);
    await page.getByRole("button", { name: "Напиши тест" }).press("Enter");
    await page.clock.runFor(1700);
    const edge = (await page.locator(".window").boundingBox())!.y;
    expect((await faces(page)).every(({ y }) => y > edge), "all three write").toBe(true);
    expect((await watch(page, 1500)).isFire).toBe(false);
  });

  test("later in the film a head that is touched keeps its distance and singes the cursor", async ({ page }) => {
    await openByHand(page);
    await goByHand(page, moments.asks, 1500);
    const [, codex] = await faces(page);
    const { x, y } = codex!;
    await page.mouse.move(x, y);
    await page.clock.runFor(60);
    await page.mouse.down();
    await page.mouse.up();
    const { isFire, seen } = await watch(page, 1500);
    expect(isFire).toBe(true);
    expect(seen.filter(({ flames }) => flames.length > 1)).toEqual([]);
    // Now it is on the other side of the flame.
    expect((await faces(page))[1]!.x).toBeGreaterThan(x + 8);
    expect(seen.at(-1)!.smokes, "the cursor smokes").toBe(true);
    await page.clock.runFor(4000);
    await page.mouse.move(x, y + 300);
    await page.mouse.down();
    await page.mouse.up();
    expect((await watch(page, 900)).isFire, "a press beside it").toBe(false);
  });
});

test("nothing that burns or smokes lies on words, on a phone, an iPad and a Mac", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "chrome", "the sizes are the same everywhere");
  test.setTimeout(240_000);
  /** How many of the letters at a moment are under something. The window is in front of all of it. */
  const covered = (page: Page) =>
    page.evaluate(() => {
      const paths = ["fire", "smoke"].map((color) => document.querySelector<SVGPathElement>(`:is(.necks, .lair) path[fill="var(--${color})"]`)!);
      const words = [...document.querySelectorAll(".words :is(h1, h2, .lead, a), .head :is(a, .name)")];
      return words.flatMap((one) => {
        const range = document.createRange();
        range.selectNodeContents(one);
        return [...range.getClientRects()].flatMap(({ left, top, width, height }) => {
          if (top > innerHeight || top + height < 0) return [];
          const places = [0.02, 0.2, 0.4, 0.6, 0.8, 0.98].flatMap((x) => [0.25, 0.75].map((y) => [left + width * x, top + height * y]));
          const isUnder = places.some(([x, y]) =>
            paths.some((path) => path.getAttribute("d") && path.isPointInFill(new DOMPoint(x, y).matrixTransform(path.getScreenCTM()!.inverse()))),
          );
          return isUnder ? [one.textContent!.slice(0, 30)] : [];
        });
      });
    });
  for (const [width, height] of [[360, 640], [390, 745], [820, 1180], [1180, 820], [1440, 810]] as const) {
    const page = await browser.newPage({ viewport: { width, height }, baseURL });
    await openByHand(page);
    const salute = () => page.locator(".get:visible").last().evaluate((one: HTMLElement) => { one.removeAttribute("href"); one.click(); });
    for (const [name, moment, lasts] of [["salute", 0, 2600], ["duel", 0, 4600], ["roast", 2.58, 3600], ["ring", 2.96, 2600], ["push", 6.95, 2600], ["dry", 12.7, 5600], ["camp", 14, 3000]] as const) {
      if (moment) await goByHand(page, moment, name === "camp" ? 2500 : 0);
      if (name === "salute" || name === "camp") await salute();
      if (name === "duel") {
        const [, , { x, y }] = (await faces(page)) as [Head, Head, Head];
        await page.mouse.click(x, y);
      }
      let isAnything = false;
      for (let ms = 0; ms < lasts; ms += 90) {
        const { flames, smokes } = await blaze(page);
        isAnything ||= flames.length > 0 || smokes;
        expect(await covered(page), `${name} at ${width}x${height}, ${ms} ms`).toEqual([]);
        await page.clock.runFor(90);
      }
      expect(isAnything, `${name} at ${width}x${height}`).toBe(true);
    }
    await page.close();
  }
});

test.describe("the camp at the end", () => {
  test("the sign stands on its sheet, and below it all three are asleep by the fire", async ({ page }) => {
    await open(page);
    await goTo(page, moments.yours, 2600);
    const [sheet, hearth, words] = await Promise.all([".nest svg", ".hearth", "#yours .words"].map(async (one) => (await page.locator(one).boundingBox())!));
    // All of the sign can be seen: it is square and inside the browser.
    expect(sheet!.width).toBeCloseTo(sheet!.height, 0);
    expect(sheet!.y).toBeGreaterThanOrEqual(8);
    expect(hearth!.y).toBeGreaterThan(words!.y + words!.height);
    await expect(page.locator(".hearth")).toBeInViewport({ ratio: 0.9 });
    const asleep = await faces(page);
    expect(asleep).toHaveLength(3);
    for (const { lid, y } of asleep) {
      expect(lid).toBeLessThan(-0.3);
      expect(y).toBeGreaterThan(words!.y + words!.height);
    }
  });

  test("they come home before the eyes of the reader, the lowest one first, and only once", async ({ page }) => {
    await openByHand(page);
    await goByHand(page, moments.yours, 60);
    const { width } = page.viewportSize()!;
    const seen = [(await faces(page)).length];
    for (let time = 0; time < 2; time += 1) {
      await page.clock.runFor(230);
      const all = await faces(page);
      seen.push(all.length);
      expect(all.every(({ lid }) => lid > -0.3), "nobody sleeps on the way").toBe(true);
    }
    expect(seen).toEqual([1, 2, 3]);
    await page.clock.runFor(2600);
    const asleep = await faces(page);
    for (const { x, lid } of asleep) {
      expect(x).toBeLessThan(width - 30);
      expect(lid).toBeLessThan(-0.3);
    }
    // Whoever comes back finds them there.
    await goByHand(page, 0, 600);
    await goByHand(page, moments.yours, 60);
    for (const [bar, { x }] of (await faces(page)).entries()) expect(Math.abs(x - asleep[bar]!.x)).toBeLessThan(6);
  });

  test("whoever opens an answer above them does not lose them: they lie on the ground of their scene", async ({ page }) => {
    await openByHand(page);
    const open = () => page.locator("#asked summary").evaluateAll((all) => all.slice(0, 3).forEach((one) => (one as HTMLElement).click()));
    await open();
    await goByHand(page, moments.yours, 3000);
    const { y, height } = (await page.locator(".hearth").boundingBox())!;
    for (const head of await faces(page)) {
      expect(head.y).toBeLessThan(y + height);
      expect(head.y).toBeGreaterThan(y - 60);
    }
  });

  test("somebody who comes near opens one eye, and only one", async ({ page, isMobile }) => {
    test.skip(isMobile);
    await openByHand(page);
    await goByHand(page, moments.yours, 3000);
    const [claude] = await faces(page);
    await page.mouse.move(claude!.x + 4, claude!.y - 10);
    await page.clock.runFor(250);
    expect((await faces(page)).map(({ lid }) => lid > -0.25)).toEqual([true, false, false]);
    await page.clock.runFor(2500);
    expect((await faces(page)).map(({ lid }) => lid > -0.25)).toEqual([false, false, false]);
  });

  test("pulled over the end of the page they are pushed together, and grumble", async ({ page }) => {
    await openByHand(page);
    await goByHand(page, moments.yours, 3000);
    const before = await faces(page);
    /** Safari lets the page go on for a while. No tool can do that, so the browser says it is so much higher. */
    const pull = async (over: number) => {
      await page.evaluate((over) => {
        const real = document.documentElement.scrollHeight - scrollY;
        Object.defineProperty(window, "innerHeight", { configurable: true, get: () => real + over });
        dispatchEvent(new Event("scroll"));
      }, over);
      await page.clock.runFor(700);
    };
    await pull(70);
    const pushed = await faces(page);
    for (const bar of [0, 1, 2]) expect(pushed[bar]!.y).toBeLessThan(before[bar]!.y - 4);
    expect(pushed.every(({ lid }) => lid > -0.3)).toBe(true);
    expect((await blaze(page)).smokes).toBe(true);
    await pull(-400);
    await page.clock.runFor(2500);
    expect((await faces(page)).every(({ lid }) => lid < -0.3)).toBe(true);
  });

  test("one of them snores rings", async ({ page }) => {
    await openByHand(page);
    await goByHand(page, moments.yours, 1000);
    expect((await watch(page, 6500)).seen.some(({ isRing }) => isRing)).toBe(true);
  });

  test("on a phone whose bars have gone away the sign still stands above the words, whole", async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== "chrome", "only here the bars are played");
    // No tool has the bars of Safari. When they are gone, 100svh is smaller than the window: so it is made smaller.
    const page = await browser.newPage({ viewport: { width: 393, height: 745 }, baseURL });
    await page.route(/\/$|site\.js$/, async (route) => {
      const answer = await route.fetch();
      const body = (await answer.text()).replace(/(\d+(?:\.\d+)?)svh/g, "calc($1 * 6.59px)");
      await route.fulfill({ response: answer, body });
    });
    await open(page);
    await goTo(page, moments.yours, 1500);
    const [sheet, words, section, line] = await Promise.all([".nest svg", "#yours h2", "#yours", ".foot"].map(async (one) => (await page.locator(one).boundingBox())!));
    expect(sheet!.y).toBeGreaterThanOrEqual(8);
    expect(sheet!.y + sheet!.height).toBeLessThan(words!.y);
    expect(section!.height + line!.height).toBeGreaterThanOrEqual(745);
    await page.close();
  });

  test("it costs nothing while it is out of sight", async ({ page }) => {
    // Without chance, so that nobody blinks while the pictures are counted.
    await page.addInitScript(() => (Math.random = () => 0.99));
    await openByHand(page, 9500);
    const running = () => page.evaluate(() => document.getAnimations().filter(({ playState }) => playState === "running").length);
    /** How many pictures are painted in a second. */
    const painted = () =>
      page.evaluate(() => {
        const told = window as unknown as { painted: number };
        const ask = requestAnimationFrame;
        told.painted = 0;
        window.requestAnimationFrame = (then) => ask((now) => { told.painted += 1; then(now); });
      });
    const pictures = async () => {
      await page.clock.runFor(1000);
      return page.evaluate(() => (window as unknown as { painted: number }).painted);
    };
    await painted();
    expect(await pictures()).toBe(0);
    await expect.poll(running).toBe(0);
    // Between the stage and the camp there are rooms, and there nobody draws a dragon.
    for (const room of ["#looks .moods", "#tea-title"]) {
      await page.locator(room).scrollIntoViewIfNeeded();
      await page.clock.runFor(2500);
      await painted();
      expect(await pictures(), `at ${room}`).toBe(0);
    }
    await goByHand(page, moments.yours, 3000);
    expect(await running(), "here it burns").toBeGreaterThan(10);
    await goByHand(page, 0, 2500);
    await expect.poll(running).toBe(0);
  });
});

test("whoever wants no motion gets none of it: the camp is asleep, and nothing burns, turns or smokes", async ({ browser, baseURL }, info) => {
  const { viewport, isMobile, userAgent } = info.project.use;
  const page = await browser.newPage({ viewport, isMobile, userAgent, reducedMotion: "reduce", baseURL });
  await page.goto("/");
  await page.locator(".hearth").scrollIntoViewIfNeeded();
  await expect(page.locator(".camp .asleep path")).toHaveCount(3);
  for (const one of await page.locator(".camp .asleep path").all()) await expect(one).toBeVisible();
  await expect(page.locator(".hearth")).toBeInViewport();
  const picture = () => page.screenshot({ animations: "allow" });
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  await page.waitForTimeout(400);
  const before = await picture();
  const { x, y, width, height } = (await page.locator(".camp").boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await page.locator(".get").last().evaluate((one: HTMLElement) => { one.removeAttribute("href"); one.click(); });
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(await page.locator(".lair *, .necks *").count()).toBe(0);
  // Only the button may look pressed.
  expect(await difference(page, before, await picture())).toBeLessThan(0.002);
  await page.close();
  // The page that is not there keeps still as well.
  const other = await browser.newPage({ viewport, reducedMotion: "reduce", baseURL });
  await other.goto("/no/such");
  await expect(other.locator(".culprit")).toBeVisible();
  expect(await other.evaluate(() => document.getAnimations().length)).toBe(0);
  await other.close();
});
