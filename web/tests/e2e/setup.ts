import { test as base, expect } from "@playwright/test";
import { MockCore } from "../mock/core.ts";
import { type Language, speak } from "../mock/language.ts";
import { pretendOthers } from "../mock/others.ts";
import { withoutSpeakers } from "../mock/unplugged.ts";
import { chat, claudeOwn, codexOwn, projects, Scribe, world } from "../mock/world.ts";

interface Options {
  /** What the pretend Mac speaks, and with it everything it has: `word` of tests/mock/language.ts. */
  language: Language;
}

interface Fixtures {
  /** A pretend Mac with chats in every state. The browser is already connected to it. */
  core: MockCore;
  /** Another pretend Mac, with one chat that is much longer than a page of history. */
  long: MockCore;
  /** Words of the browser about something that went wrong and was not expected. */
  complaints: string[];
}

/** For a test that goes through many screens. The machines of GitHub draw without a graphics card, five times slower. */
export const SLOWER = process.env.CI ? 5 : 1;

/** Two copies of the page can be tested at the same time, each from a port of its own. */
export const PORT = Number(process.env.GORYNYCH_TEST_PORT ?? 5290);

/** How many messages of the person are in the long chat. Each has one short answer. */
export const ROUNDS = 150;

export const test = base.extend<Options & Fixtures>({
  /** Nobody beside this machine ever hears a test. */
  browser: [({ browser }, use) => use(withoutSpeakers(browser)), { scope: "worker" }],

  /** Where something filters the net of a Mac, a line of Chrome breaks now and then before the first word, also one to that very Mac. */
  page: async ({ page }, use) => {
    const go = page.goto.bind(page);
    page.goto = (...where) =>
      go(...where).catch((problem: Error) => {
        if (!problem.message.includes("ERR_SOCKET_NOT_CONNECTED")) throw problem;
        return go(...where);
      });
    await use(page);
  },

  language: ["ru", { option: true }],
  /** Whoever has the Mac in English has the browser in it as well, with a clock of twelve hours. */
  locale: ({ language }, use) => use(language === "en" ? "en-US" : "ru-RU"),

  core: async ({ context, language }, use, info) => {
    speak(language);
    const core = new MockCore(world());
    await core.start(PORT + info.parallelIndex);
    await context.addCookies([core.cookie]);
    await pretendOthers(context);
    await use(core);
    await core.stop();
  },

  long: async ({ context, language }, use, info) => {
    speak(language);
    const accounts = [claudeOwn(), codexOwn()];
    const one = chat("long", "Очень длинный чат", accounts);
    const scribe = new Scribe(Date.now() - 3 * 3_600_000);
    for (let round = 1; round <= ROUNDS; round += 1) {
      const member = one.members[round % 2]!;
      scribe.ask(one, `Вопрос ${round}`, [member]);
      scribe.answer(member, `Ответ ${round}.\n\nЕщё абзац, чтобы ответ занимал место.`).end(member);
    }
    const core = new MockCore({ accounts, projects, chats: [one], events: scribe.events });
    await core.start(PORT + info.parallelIndex + 2);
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
        const isNetwork =
          /failed to load resource|ERR_|network connection was lost|could not connect|due to access control|EventSource|respondWith received an error: TypeError: Load failed|Cannot load http/i;
        // The Mac reads one kind of keys, and Chrome would like to hear of two. And a test that looks into the locked frame of a
        // foreign page would run a script there, and is not let either.
        const isAdvice = /pubKeyCredParams is missing|^Blocked script execution/;
        if (!isNetwork.test(words) && !isAdvice.test(words)) complaints.push(words);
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
