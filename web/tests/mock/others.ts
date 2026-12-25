import type { BrowserContext, Page } from "@playwright/test";

/** The two whom the page of a phone asks whether there is a net at all (src/way/way.ts). */
export const OTHERS = { internet: "https://www.apple.com/", tailscale: "https://derp1.tailscale.com/" } as const;

export type Others = Record<keyof typeof OTHERS, boolean>;

interface Pretended {
  there?: Others;
  asked: { who: string; how: RequestInit | undefined }[];
}

/**
 * No test ever asks them. They answer or fail as it is said here, from the next page on, and the last word counts. It has to be done in
 * the page itself: Playwright does not see what goes out while a service worker is there.
 */
export async function pretendOthers(context: BrowserContext, there: Others = { internet: true, tailscale: true }) {
  await context.addInitScript(
    ([others, there]) => {
      const here = globalThis as unknown as { others?: Pretended };
      const isSetUp = here.others !== undefined;
      here.others ??= { asked: [] };
      here.others.there = there;
      if (isSetUp) return;
      const { fetch } = window;
      window.fetch = (input, how) => {
        const who = (Object.keys(others) as (keyof Others)[]).find((who) => String(input).startsWith(others[who]));
        if (!who) return fetch(input, how);
        here.others!.asked.push({ who, how: { ...how, signal: undefined } });
        return here.others!.there![who] ? Promise.resolve(new Response()) : Promise.reject(new TypeError("Load failed"));
      };
    },
    [OTHERS, there] as const,
  );
}

/** Whom this page has asked, and how. */
export const askedOthers = (page: Page) => page.evaluate(() => (globalThis as unknown as { others: Pretended }).others.asked);
