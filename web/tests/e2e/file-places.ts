import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { arrived, attach, carry, paper, picture, picturesIn, saidWith } from "./file-steps.ts";
import { expect } from "./setup.ts";
import { messageBox, messages } from "./steps.ts";

interface Place {
  name: string;
  path: string;
  /** What the Mac has from here on, also for the places after this one. */
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
}

const figma = () => ({
  tool: "Инструмент",
  title: "figma: use_figma",
  detail: `{\n  "file": "${word("Главная", "Home")}",\n  "action": "create_frame"\n}`,
  always: "figma/use_figma",
});

/** Pictures, files and a yes that lasts, for the checks that go through all pages. */
export const filePlaces = (): Place[] => [
  {
    name: "files beside a message that is being written",
    path: "/chat/safari",
    act: async (page, core) => {
      await attach(page, picture(word("макет.png", "mockup.png"), 390, 844), paper(word("Бриф на главную страницу, версия 3.pdf", "Brief for the first page, version 3.pdf"), 1_240_000));
      await arrived(page, 2);
      core.failures.push({ request: "POST /api/files", how: "refuse", problem: word("Файл не сохранился", "The file could not be saved") });
      await attach(page, paper(word("смета.pdf", "estimate.pdf")), { ...paper(word("очень длинное имя пустого файла.txt", "a very long name of an empty file.txt")), bytes: Buffer.alloc(0) });
      await expect(page.getByText(word("Файл не дошёл.", "The file did not get through."))).toBeVisible();
    },
  },
  {
    name: "a message that waits for its files",
    path: "/chat/safari",
    act: async (page, core) => {
      const release = core.hold("POST /api/files");
      await attach(page, picture(word("макет.png", "mockup.png"), 390, 844), picture(word("экран.png", "screen.png"), 1600, 900), paper(word("бриф.pdf", "brief.pdf")));
      await messageBox(page).fill(word("Вот макеты", "Here are the mockups"));
      await page.getByRole("button", { name: word("Отправить", "Send"), exact: true }).click();
      await expect(messages(page).last().getByRole("progressbar")).toHaveCount(3);
      setTimeout(release, 3000);
    },
  },
  {
    name: "something carried over a chat",
    path: "/chat/safari",
    act: async (page) => {
      await expect(messageBox(page)).toBeVisible();
      await carry(page.getByRole("heading", { level: 1 }), [picture(word("макет.png", "mockup.png"))]);
      await expect(page.getByText(word("Отпусти, чтобы приложить", "Drop to attach"))).toBeVisible();
    },
  },
  {
    name: "pictures and files in a chat",
    path: "/chat/toast",
    before(core) {
      saidWith(core, word("Вот, посмотри", "Take a look at this"), [picture(word("экран.png", "screen.png"), 1600, 900)], "toast");
      // While somebody is at work the next one would stand in the line.
      core.actor("toast", 1).finish();
      const long = word("Очень длинное имя файла, которое не помещается ни на одном телефоне в мире, версия 3.pdf", "A very long name of a file that does not fit on any phone in the world, version 3.pdf");
      saidWith(
        core,
        "",
        [1, 2, 3, 4].map((place) => picture(`${place}.png`, 390, 844)).concat(paper(long, 1_240_000), paper(word("бриф.pdf", "brief.pdf"))),
        "toast",
      );
    },
    act: (page) => expect(picturesIn(messages(page).last())).toHaveCount(4),
  },
  {
    name: "a picture over everything",
    path: "/chat/toast",
    act: async (page) => {
      await messages(page).last().getByRole("button", { name: "2.png" }).click();
      await expect(page.getByRole("dialog", { name: "2.png" })).toBeVisible();
    },
  },
  {
    name: "an ask that can be allowed for good",
    path: "/chat/video",
    act: async (page, core) => {
      core.actor("video").ask(figma());
      await expect(page.getByRole("button", { name: word("Разрешать всегда", "Always allow") })).toBeVisible();
    },
  },
  {
    name: "what was allowed for good",
    path: "/settings",
    before(core) {
      core.state.settings = { ...core.state.settings, allowed: ["figma/use_figma", "linear/create_issue"] };
    },
    act: (page) => expect(page.getByRole("list", { name: word("Не спрашивать об этом", "Do not ask about these") })).toBeVisible(),
  },
];
