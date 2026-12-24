import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/** What stands in the way of somebody who sees less, hears the page or leads it with the keyboard. */
export async function hindrances(page: Page, part = "html"): Promise<string[]> {
  // Dialogs fade in, and half-faded text has no contrast.
  await page.waitForTimeout(200);
  const { violations } = await new AxeBuilder({ page }).include(part).analyze();
  const serious = violations.filter(({ impact }) => impact === "serious" || impact === "critical");
  return serious.flatMap(({ id, nodes }) =>
    nodes.map(({ target, failureSummary }) => `${id}: ${target.join(" ")} ${failureSummary?.split("\n").at(-1)?.trim()}`),
  );
}

/** What goes past the edge of the screen, and what can be pushed sideways though it should not. */
export const pastTheEdge = (page: Page) =>
  page.evaluate(() => {
    const scrolls = (one: Element) => /auto|scroll/.test(getComputedStyle(one).overflowX);
    const past: string[] = [];
    for (const one of document.querySelectorAll<HTMLElement>("body *")) {
      const { left, right, width } = one.getBoundingClientRect();
      // One pixel wide are the words that are only for listening.
      if (width <= 1 || (left >= -0.5 && right <= innerWidth + 0.5)) continue;
      // Tables, code and the row of members scroll inside themselves, and a long name ends with an ellipsis.
      let around = one.parentElement;
      while (around && !scrolls(around) && getComputedStyle(around).textOverflow !== "ellipsis") around = around.parentElement;
      if (around && around.getBoundingClientRect().right <= innerWidth + 0.5) continue;
      past.push(`${one.tagName} ${one.className.toString().slice(0, 60)} ${Math.round(left)}..${Math.round(right)}`);
    }
    const pages = [document.documentElement, ...document.querySelectorAll(".scroller")];
    const sideways = pages.filter((one) => one.scrollWidth > one.clientWidth).map((one) => one.className);
    return { past: past.slice(0, 5), sideways };
  });

/** What is too small for a finger: less than 44 px. */
export const tooSmall = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    // Of several dialogs the last one lies on top.
    const scope = [...document.querySelectorAll("[role=dialog]")].at(-1) ?? document.body;
    for (const one of scope.querySelectorAll<HTMLElement>("a, button, summary, input, textarea, [role=combobox], [role=tab]")) {
      // Links inside a text are as tall as the text. A checkbox is pressed together with its whole row.
      if (one.closest(".prose")) continue;
      const target = one.closest("label") ?? one;
      const { width, height } = target.getBoundingClientRect();
      if (width === 0 || height === 0) continue;
      if (width < 43.5 || height < 43.5) {
        const words = one.getAttribute("aria-label") ?? one.innerText;
        found.push(`${words.slice(0, 40)}: ${Math.round(width)} x ${Math.round(height)}`);
      }
    }
    return found;
  });

/**
 * Russian that is left in an English page: what is seen, what is only heard or shown under the pointer, and the title of
 * the tab. A language that is called as it calls itself says so by `lang`.
 */
export const inRussian = (page: Page) =>
  page.evaluate(() => {
    const isRussian = (words: string | null) => /[\u0400-\u04ff]/.test(words ?? "");
    const found = [document.title].filter(isRussian);
    for (const one of document.querySelectorAll<HTMLElement>("body *")) {
      if (one.closest("[lang=ru]") || ["SCRIPT", "STYLE"].includes(one.tagName)) continue;
      const own = [...one.childNodes].filter(({ nodeType }) => nodeType === Node.TEXT_NODE).map(({ nodeValue }) => nodeValue);
      const said = ["aria-label", "aria-description", "aria-roledescription", "title", "placeholder", "alt"].map((name) => one.getAttribute(name));
      const typed = one instanceof HTMLInputElement || one instanceof HTMLTextAreaElement ? one.value : "";
      for (const words of [...own, ...said, typed]) if (isRussian(words)) found.push(`${one.tagName}: ${words!.trim().slice(0, 80)}`);
    }
    return [...new Set(found)];
  });
