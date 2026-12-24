import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { arrived, attach, carry, paper, picture, saidWith } from "./file-steps.ts";
import { expect } from "./setup.ts";
import { messageBox, messages } from "./steps.ts";

interface Place {
  name: string;
  path: string;
  /** What the Mac has from here on, also for the places after this one. */
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
}

const figma = {
  tool: "Инструмент",
  title: "figma: use_figma",
  detail: '{\n  "file": "Главная",\n  "action": "create_frame"\n}',
  always: "figma/use_figma",
};

/** Pictures, files and a yes that lasts, for the checks that go through all pages. */
export const filePlaces: Place[] = [
  {
    name: "files beside a message that is being written",
    path: "/chat/safari",
    act: async (page, core) => {
      await attach(page, picture("макет.png", 390, 844), paper("Бриф на главную страницу, версия 3.pdf", 1_240_000));
      await arrived(page, 2);
      core.failures.push({ request: "POST /api/files", how: "refuse", problem: "Файл не сохранился" });
      await attach(page, paper("смета.pdf"), { ...paper("очень длинное имя пустого файла.txt"), bytes: Buffer.alloc(0) });
      await expect(page.getByText("Файл не дошёл.")).toBeVisible();
    },
  },
  {
    name: "a message that waits for its files",
    path: "/chat/safari",
    act: async (page, core) => {
      const release = core.hold("POST /api/files");
      await attach(page, picture("макет.png", 390, 844), picture("экран.png", 1600, 900), paper("бриф.pdf"));
      await messageBox(page).fill("Вот макеты");
      await page.getByRole("button", { name: "Отправить", exact: true }).click();
      await expect(messages(page).last().getByRole("progressbar")).toHaveCount(3);
      setTimeout(release, 3000);
    },
  },
  {
    name: "something carried over a chat",
    path: "/chat/safari",
    act: async (page) => {
      await expect(messageBox(page)).toBeVisible();
      await carry(page.getByRole("heading", { level: 1 }), [picture("макет.png")]);
      await expect(page.getByText("Отпусти, чтобы приложить")).toBeVisible();
    },
  },
  {
    name: "pictures and files in a chat",
    path: "/chat/toast",
    before(core) {
      saidWith(core, "Вот, посмотри", [picture("экран.png", 1600, 900)], "toast");
      const long = "Очень длинное имя файла, которое не помещается ни на одном телефоне в мире, версия 3.pdf";
      saidWith(
        core,
        "",
        [1, 2, 3, 4].map((place) => picture(`${place}.png`, 390, 844)).concat(paper(long, 1_240_000), paper("бриф.pdf")),
        "toast",
      );
    },
    act: (page) => expect(messages(page).last().getByRole("button")).toHaveCount(4),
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
      core.actor("video").ask(figma);
      await expect(page.getByRole("button", { name: "Разрешать всегда" })).toBeVisible();
    },
  },
  {
    name: "what was allowed for good",
    path: "/settings",
    before(core) {
      core.state.settings = { ...core.state.settings, allowed: ["figma/use_figma", "linear/create_issue"] };
    },
    act: (page) => expect(page.getByRole("list", { name: "Не спрашивать об этом" })).toBeVisible(),
  },
];
