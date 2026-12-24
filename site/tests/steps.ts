import { expect, type Page } from "@playwright/test";
import { loaded, written } from "../scenes/film.ts";

/** Opens the page and waits until the first answers are written and the later scenes are there. */
export async function open(page: Page, address = "/") {
  await page.goto(address);
  await loaded(page);
  await written(page);
}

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

const HEADS = ["claude", "codex", "antigravity"];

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
