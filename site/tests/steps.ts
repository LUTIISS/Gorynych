import { expect, type Page } from "@playwright/test";
import { loaded, stopClock, written } from "../scenes/film.ts";

const HEADS = ["claude", "codex", "antigravity"];

/** Two of the heads play before whoever only looks, and never before somebody who reads with the keyboard (main.ts). A test needs it quiet. */
const readByKeys = (page: Page) => page.keyboard.press("Shift");

/** Opens the page and waits until the first answers are written and the later scenes are there. */
export async function open(page: Page, address = "/") {
  await page.goto(address);
  await readByKeys(page);
  await loaded(page);
  await written(page);
}

/** Opens the page with a clock that is moved by hand. So a joke can be looked at moment by moment. */
export async function openByHand(page: Page, pass = 9000) {
  await stopClock(page);
  await page.goto("/");
  await readByKeys(page);
  await loaded(page);
  await page.clock.runFor(pass);
}

export interface Head {
  /** Where its eye is in the browser, and which way it looks. */
  x: number;
  y: number;
  looks: "left" | "right";
  /** As in necks.ts: near 1 it is wide open, below 0 it is nearly or quite shut. */
  lid: number;
  /** How far its chin is below its eye, in parts. Full cheeks hang down. */
  chin: number;
}

/** The three heads, wherever they are. */
export const faces = (page: Page): Promise<Head[]> =>
  page.evaluate((names) => {
    const all = [...document.querySelectorAll<SVGPathElement>(":is(.necks, .lair) path")];
    return names.flatMap((name) => {
      const one = all.find((path) => path.getAttribute("fill") === `var(--${name})` && path.getAttribute("d")!.lastIndexOf("M") > 0);
      if (!one) return [];
      const [body, eye] = one.getAttribute("d")!.split("M").slice(-2) as [string, string];
      const [x, y, size, , , large, , toX, toY] = eye.split(/[^\d.-]+/).filter(Boolean).map(Number) as number[];
      const matrix = one.getScreenCTM()!;
      const at = (x: number) => matrix.a * x + matrix.e;
      const across = Math.hypot(toX! - x!, toY! - y!) / 2 / size!;
      const middle = at((x! + toX!) / 2);
      const part = size! / 1.7;
      const corners = [...body.matchAll(/[LQ]([^LQAHVZ]*)/g)].flatMap(([, words]) => {
        const all = words!.trim().split(/\s+/).map(Number);
        return all.flatMap((down, place) => (place % 2 && Math.abs(all[place - 1]! - x!) < 14 * part ? [down] : []));
      });
      return {
        chin: (Math.max(...corners) - y!) / part,
        x: middle,
        y: y! + matrix.f,
        looks: middle < at(Number.parseFloat(body)) ? ("left" as const) : ("right" as const),
        lid: Math.sqrt(Math.max(0, 1 - across ** 2)) * (large ? 1 : -1),
      };
    });
  }, HEADS);

/** What burns, what smokes and who is black at this moment: how many flames there are, and where each of them begins. */
export const blaze = (page: Page) =>
  page.evaluate(() => {
    const shape = (color: string) => {
      const path = document.querySelector<SVGPathElement>(`:is(.necks, .lair) path[fill="var(--${color})"]`)!;
      return { path, d: path.getAttribute("d") ?? "" };
    };
    const [fire, smoke, soot] = [shape("fire"), shape("smoke"), shape("soot")];
    const matrix = fire.path.getScreenCTM()!;
    const flames = fire.d.split("M").slice(1).map((way) => {
      const numbers = way.split(/[^\d.-]+/).filter(Boolean).map(Number);
      const xs = numbers.filter((_, place) => place % 2 === 0).map((x) => x + matrix.e);
      const ys = numbers.filter((_, place) => place % 2 === 1).map((y) => y + matrix.f);
      const [wide, high] = [xs, ys].map((all) => Math.max(...all) - Math.min(...all)) as [number, number];
      return { x: xs[0]!, y: ys[0]!, wide, high };
    });
    // A ring has a hole, which goes round the other way.
    return { flames, smokes: smoke.d !== "", isRing: / 0 1 0 /.test(smoke.d) && / 0 1 1 /.test(smoke.d), isSooty: soot.d !== "" };
  });

/** The words can really be seen in the window: inside the browser, not covered by a hidden screen, not faded out. */
export const isSeen = (page: Page, words: string) =>
  page.evaluate((words) => {
    const clear = (one: Element): boolean => {
      if (getComputedStyle(one).visibility === "hidden") return false;
      for (let at: Element | null = one; at; at = at.parentElement ?? ((at.getRootNode() as ShadowRoot).host || null)) {
        if (Number(getComputedStyle(at).opacity) < 0.9) return false;
      }
      return true;
    };
    const roots = [...document.querySelectorAll(".screen")].map((one) => one.shadowRoot!);
    const all = [...roots.flatMap((root) => [...root.querySelectorAll("*")]), ...document.querySelectorAll(".lock *")];
    return all.some((one) => {
      const isIts = one.children.length === 0 || [...one.childNodes].some((node) => node.nodeType === Node.TEXT_NODE);
      if (!isIts || !one.textContent!.includes(words)) return false;
      const { top, bottom, left, right } = one.getBoundingClientRect();
      return bottom > 0 && top < innerHeight && right > 0 && left < innerWidth && bottom > top && clear(one);
    });
  }, words);

function readHeads(names: string[]) {
  const frame = document.querySelector(".window");
  if (!frame) return [];
  const { top } = frame.getBoundingClientRect();
  return names.map((name) => {
    const ways = [...document.querySelectorAll(`.necks path[fill="var(--${name})"]`)].map((path) => path.getAttribute("d")!);
    // The eye is a line of its own at the end of the whole neck.
    const eye = ways.find((way) => way.lastIndexOf("M") > 0)?.split("M").at(-1);
    if (!eye) return "away";
    const [x, y, size, , , , , toX, toY] = eye.split(/[^\d.-]+/).filter(Boolean).map(Number) as number[];
    return `${y! < top ? "up" : "in"}${Math.hypot(toX! - x!, toY! - y!) < size! ? ", looks" : ""}`;
  });
}

/** What each of the three does at this moment: its head is over the window, in it, or away, and its eye may be wide open. */
export const heads = (page: Page) => page.evaluate(readHeads, HEADS);

/** The same, written down from the first moment of the page on, each time when something changes. */
export async function watchHeads(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(`{
    const seen = (window.seen = []);
    const read = ${readHeads.toString()};
    const look = () => {
      const now = read(${JSON.stringify(HEADS)}).join(" ");
      if (now && now !== seen.at(-1)) seen.push(now);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }`);
  return () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
}

/** How many screens of the app are there at this moment, one over the other. */
export const screens = (page: Page) =>
  page.locator(".screen").evaluateAll((all) => {
    const isThere = ({ visibility, opacity }: CSSStyleDeclaration) => visibility === "visible" && Number(opacity) > 0;
    return all.filter((one) => isThere(getComputedStyle(one))).length;
  });

export const expectSeen = (page: Page, words: string) =>
  expect.poll(() => isSeen(page, words), { message: `«${words}» in the window` }).toBe(true);

/** Whatever the page says to the console or fails to load. */
export function complaints(page: Page): string[] {
  const all: string[] = [];
  page.on("pageerror", (error) => all.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") all.push(message.text());
  });
  page.on("requestfailed", (request) => all.push(`${request.url()} ${request.failure()?.errorText}`));
  page.on("response", (response) => {
    if (response.status() >= 400) all.push(`${response.url()} ${response.status()}`);
  });
  return all;
}

/** What the keyboard has come to, also inside of a window: its name, or its words. */
export const reached = (page: Page): Promise<string> =>
  page.evaluate(() => {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    const label = at instanceof HTMLInputElement ? at.labels?.[0] : undefined;
    return (at?.getAttribute("aria-label") ?? (label ?? at)?.textContent ?? "").replace(/\s+/g, " ").trim();
  });
