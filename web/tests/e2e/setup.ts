import { test as base, expect } from "@playwright/test";
import { MockCore } from "../mock/core.ts";
import { world } from "../mock/world.ts";

interface Fixtures {
  /** A pretend Mac with chats in every state. The browser is already connected to it. */
  core: MockCore;
  /** Words of the browser about something that went wrong and was not expected. */
  complaints: string[];
}

export const test = base.extend<Fixtures>({
  core: async ({ context }, use, info) => {
    const core = new MockCore(world());
    await core.start(5290 + info.parallelIndex);
    await context.addCookies([core.cookie]);
    await use(core);
    await core.stop();
  },

  complaints: [
    async ({ page }, use) => {
      const complaints: string[] = [];
      page.on("pageerror", (error) => complaints.push(error.message));
      page.on("console", (message) => {
        if (message.type() !== "error" && message.type() !== "warning") return;
        const words = message.text();
        // Tests break the connection and refuse requests on purpose, and every browser tells about it in its own way.
        const isNetwork = /failed to load resource|ERR_|network connection was lost|could not connect|due to access control|EventSource/i;
        if (!isNetwork.test(words)) complaints.push(words);
      });
      await use(complaints);
      expect(complaints, "nothing unexpected in the console").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** The page is 48 rem wide or more, so the sidebar is there. */
export const isWide = (width: number | undefined) => (width ?? 0) >= 768;
