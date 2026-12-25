import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/** What stands in the way of somebody who sees less, hears the page or leads it with the keyboard. */
export async function hindrances(page: Page, part = "html"): Promise<string[]> {
  // Dialogs fade in, and half-faded text has no contrast.
  await page.waitForTimeout(200);
  // Nothing runs in a locked frame, so nobody can look into it from there, and the browser would wait for an answer.
  const { violations } = await new AxeBuilder({ page }).include(part).exclude("iframe[sandbox]").analyze();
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

/**
 * Words of a part of the page that are seen only in part: an edge goes through them, or they end with three dots. What is
 * out of sight as a whole is there for listening, or has made room on purpose.
 */
export const cutWords = (page: Page, part: string) =>
  page.evaluate((part) => {
    const found: string[] = [];
    for (const scope of document.querySelectorAll<HTMLElement>(part)) {
      const texts = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const node = texts.currentNode;
        if (!node.nodeValue?.trim()) continue;
        const seen = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
        for (let one = node.parentElement; one; one = one.parentElement) {
          const { overflowX, overflowY } = getComputedStyle(one);
          const { left, top } = one.getBoundingClientRect();
          const [x, y] = [left + one.clientLeft, top + one.clientTop];
          if (overflowX !== "visible") [seen.left, seen.right] = [Math.max(seen.left, x), Math.min(seen.right, x + one.clientWidth)];
          // What can be scrolled into sight is not cut from above or from below.
          if (/hidden|clip/.test(overflowY)) [seen.top, seen.bottom] = [Math.max(seen.top, y), Math.min(seen.bottom, y + one.clientHeight)];
        }
        // One pixel wide are the words that are only for listening.
        if (seen.right - seen.left <= 1) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const isCut = [...range.getClientRects()].some(({ left, right, top, bottom, width, height }) => {
          const wide = Math.min(right, seen.right) - Math.max(left, seen.left);
          const high = Math.min(bottom, seen.bottom) - Math.max(top, seen.top);
          // A line may be lower than its letters could be, so a little may be missing above and below.
          return width > 0 && wide > 0 && high > 0 && (wide < width - 1 || high < height * 0.7);
        });
        if (isCut) found.push(node.nodeValue.trim().slice(0, 60));
      }
      // What stands in an empty field has no place of its own on the page, so it is measured.
      for (const one of scope.querySelectorAll<HTMLInputElement>("input[placeholder]")) {
        const box = one.getBoundingClientRect();
        if (one.value || box.width <= 1) continue;
        const style = getComputedStyle(one);
        const letters = document.createElement("canvas").getContext("2d")!;
        Object.assign(letters, { font: style.font, letterSpacing: style.letterSpacing });
        // Not `clientWidth`: Chrome leaves the padding of a field out of it, and WebKit does not.
        const edges = [style.borderLeftWidth, style.paddingLeft, style.paddingRight, style.borderRightWidth];
        const room = edges.reduce((left, edge) => left - Number.parseFloat(edge), box.width);
        const width = letters.measureText(one.placeholder).width;
        if (width > room + 1) found.push(`${one.placeholder} (${Math.round(width)} px in a field of ${Math.round(room)})`);
      }
    }
    return found;
  }, part);

/** What is too small for a finger: less than 44 px. */
export const tooSmall = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    // Of several dialogs the last one lies on top.
    const scope = [...document.querySelectorAll("[role=dialog]")].at(-1) ?? document.body;
    for (const one of scope.querySelectorAll<HTMLElement>("a, button, summary, input, textarea, [role=combobox], [role=tab]")) {
      // Links inside a text are as tall as the text.
      const isInText = one.tagName === "A" && [...one.parentElement!.childNodes].some((part) => part instanceof Text && part.data.trim() !== "");
      if (isInText || one.closest(".prose")) continue;
      // A checkbox is pressed together with its whole row, and some reach further than the words they belong to.
      const [{ width, height }, own] = [one.closest("label") ?? one, one].map((part) => part.getBoundingClientRect()) as [DOMRect, DOMRect];
      if (width === 0 || height === 0) continue;
      if ((width < 43.5 || height < 43.5) && (own.width < 43.5 || own.height < 43.5)) {
        const words = one.getAttribute("aria-label") ?? one.innerText;
        found.push(`${words.slice(0, 40)}: ${Math.round(width)} x ${Math.round(height)}`);
      }
    }
    return found;
  });

/**
 * Russian that is left in an English page, its quotation marks too: what is seen, what is only heard or shown under the pointer, and the
 * title of the tab. A language that is called as it calls itself says so by `lang`.
 */
export const inRussian = (page: Page) =>
  page.evaluate(() => {
    const isRussian = (words: string | null) => /[\u0400-\u04ff\u00ab\u00bb]/.test(words ?? "");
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
