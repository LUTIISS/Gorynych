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
