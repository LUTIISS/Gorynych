import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { arrived, attach, carry, type Given, paper, picturesIn, saidWith } from "./file-steps.ts";
import { type Area, type Color, png } from "./pictures.ts";
import { expect } from "./setup.ts";
import { messageBox, messages, sendButton } from "./steps.ts";

interface Scene {
  name: string;
  path: string;
  before?(core: MockCore): void;
  only?: "phone" | "desktop";
  act?(page: Page, core: MockCore): Promise<void>;
}

const ink: Color = [28, 28, 32];
const grey: Color = [120, 120, 130];
const white: Color = [255, 255, 255];
const line: Color = [228, 228, 233];
const blue: Color = [79, 157, 255];
const green: Color = [47, 198, 166];
const clay: Color = [229, 140, 99];

/** Everything on such a picture is counted in parts of its width. */
const painter =
  (width: number) =>
  (x: number, y: number, wide: number, tall: number, color: Color): Area => {
    const part = width / 100;
    return { at: [x * part, y * part, wide * part, tall * part], color };
  };

/** Looks like a page on a wide screen: a header, a side and three cards. */
function wideShot(name: string, accent = blue): Given {
  const area = painter(1600);
  const words = (x: number, y: number, title: number, ...lines: number[]) => [
    area(x, y, title, 2, ink),
    ...lines.map((wide, place) => area(x, y + 4 + place * 3, wide, 1.4, grey)),
  ];
  const areas = [
    ...[area(0, 0, 100, 6, white), area(3, 2, 12, 2, ink), area(84, 1.5, 13, 3, accent), area(0, 6, 20, 60, line)],
    ...[10, 15, 20, 25, 30].map((y) => area(3, y, 12, 1.6, grey)),
    ...[area(24, 10, 34, 18, white), area(62, 10, 34, 18, white), area(24, 32, 72, 18, white)],
    ...words(27, 13, 14, 27, 22),
    ...words(65, 13, 14, 27),
    ...words(27, 35, 20, 60, 52),
  ];
  return { name, type: "image/png", bytes: png(1600, 900, [240, 240, 243], areas) };
}

/** And like one on a phone. */
function phoneShot(name: string, accent = green): Given {
  const area = painter(390);
  const cards = [28, 62, 96, 130, 164].flatMap((y) => [
    ...[area(6, y, 88, 30, white), area(11, y + 5, 40, 4, ink), area(11, y + 12, 70, 3, grey), area(11, y + 18, 58, 3, grey)],
  ]);
  const areas = [area(0, 0, 100, 22, white), area(6, 12, 40, 5, ink), area(82, 11, 12, 7, accent), ...cards];
  return { name, type: "image/png", bytes: png(390, 844, [246, 246, 248], areas) };
}

const brief = paper(word("Бриф на главную страницу, версия 3.pdf", "Brief for the first page, version 3.pdf"), 1_240_000);
const tokens = { ...paper("tokens.json", 4100), type: "application/json" };

/** Pictures and files on their way, in a chat and over everything, and a yes that lasts, for the camera. */
export const fileScenes: Scene[] = [
  {
    name: "files",
    path: "/chat/safari",
    act: async (page) => {
      await attach(page, wideShot(word("Снимок экрана.png", "Screenshot.png")), phoneShot("IMG_2041.PNG"), brief, tokens);
      await arrived(page, 4);
      await messageBox(page).fill(word("Вот, посмотри, тут съехало", "Take a look, this has shifted"));
    },
  },
  {
    name: "files-going",
    path: "/chat/safari",
    act: async (page, core) => {
      await attach(page, tokens);
      await arrived(page);
      core.hold("POST /api/files");
      await attach(page, wideShot(word("Снимок экрана.png", "Screenshot.png")), phoneShot("IMG_2041.PNG"), brief);
      await expect(page.getByRole("img", { name: "IMG_2041.PNG" })).toBeVisible();
    },
  },
  {
    name: "files-failed",
    path: "/chat/safari",
    act: async (page, core) => {
      core.failures.push({ request: "POST /api/files", how: "drop", times: 2 });
      await attach(page, tokens, brief, phoneShot("IMG_2041.PNG"));
      await expect(page.getByText(word("2 файла не дошли.", "2 files did not get through."))).toBeVisible();
      await attach(page, { ...paper(word("фильм.mov", "film.mov")), bytes: Buffer.alloc(31 * 1024 * 1024) });
      await expect(page.getByText(word("больше 30 МБ", "larger than 30 MB"))).toBeVisible();
    },
  },
  {
    name: "files-waited-for",
    path: "/chat/safari",
    act: async (page, core) => {
      core.hold("POST /api/files");
      await attach(page, phoneShot("IMG_2041.PNG"), phoneShot("IMG_2042.PNG", clay), brief);
      await messageBox(page).fill(word("Два варианта, какой читается лучше?", "Two versions, which one reads better?"));
      await expect(page.getByRole("img", { name: "IMG_2042.PNG" })).toBeVisible();
      await sendButton(page).click();
      await expect(messages(page).last()).toContainText(word("Уйдёт, как только дойдут файлы.", "It goes out as soon as the files are through."));
    },
  },
  {
    name: "files-dropped",
    path: "/chat/safari",
    only: "desktop",
    act: async (page) => {
      await expect(messageBox(page)).toBeVisible();
      await carry(page.getByRole("heading", { level: 1 }), [brief]);
      await expect(page.getByText(word("Отпусти, чтобы приложить", "Drop to attach"))).toBeVisible();
    },
  },
  {
    name: "picture",
    path: "/chat/safari",
    before: (core) => void saidWith(core, word("Вот, посмотри, тут съехало", "Take a look, this has shifted"), [wideShot(word("Снимок экрана.png", "Screenshot.png"))]),
  },
  {
    name: "pictures",
    path: "/chat/safari",
    before(core) {
      const shots = [phoneShot("1.png"), phoneShot("2.png", clay), phoneShot("3.png", blue)];
      saidWith(core, word("Три варианта главной и бриф к ним", "Three versions of the first page, and the brief for them"), [...shots, brief, tokens]);
    },
  },
  {
    name: "pictures-alone",
    path: "/chat/safari",
    before: (core) => void saidWith(core, "", [wideShot(word("до.png", "before.png")), wideShot(word("после.png", "after.png"), green)]),
  },
  ...["wide", "tall"].map(
    (kind): Scene => ({
      name: `viewer-${kind}`,
      path: "/chat/safari",
      before: (core) =>
        void saidWith(core, word("Сравни", "Compare them"), [wideShot(word("Снимок экрана 2026-12-24 в 12.10.05.png", "Screenshot 2026-12-24 at 12.10.05 PM.png")), phoneShot("IMG_2041.PNG")]),
      act: async (page) => {
        await picturesIn(messages(page).last()).nth(kind === "wide" ? 0 : 1).click();
        await expect(page.getByRole("dialog")).toBeVisible();
      },
    }),
  ),
  {
    name: "new-chat-files",
    path: "/new",
    act: async (page) => {
      await attach(page, wideShot(word("Снимок экрана.png", "Screenshot.png")), brief);
      await arrived(page, 2);
    },
  },
  {
    name: "ask-for-good",
    path: "/chat/video",
    act: async (page, core) => {
      core.actor("video").ask({
        tool: "Инструмент",
        title: "figma: use_figma",
        detail: `{\n  "file": "${word("Главная", "Home")}",\n  "action": "create_frame",\n  "width": 1440\n}`,
        always: "figma/use_figma",
      });
      await expect(page.getByRole("button", { name: word("Разрешать всегда", "Always allow") })).toBeVisible();
    },
  },
  {
    name: "settings-allowed",
    path: "/settings/bounds",
    before(core) {
      core.state.settings = { allowed: ["figma/use_figma", "linear/create_issue"] };
    },
    act: (page) => page.getByRole("list", { name: word("Не спрашивать об этом", "Do not ask about these") }).evaluate((one) => one.scrollIntoView({ block: "center" })),
  },
];
