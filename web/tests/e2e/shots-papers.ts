import type { Page } from "@playwright/test";
import type { Cell } from "../../src/api/types.ts";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { allDrawn, deck, DESKTOP, nameIn, PROJECT, says, seenIn, silence } from "./paper-steps.ts";
import { expect } from "./setup.ts";

interface Scene {
  name: string;
  path: string;
  only?: "phone" | "desktop";
  /** For a window that is not as large as the screen. */
  size?: { width: number; height: number };
  before(core: MockCore): void;
  act(page: Page, core: MockCore): Promise<void>;
}

const DECK = `${DESKTOP}/${word("Обзор недели, 24 декабря.pdf", "Week in review, 24 December.pdf")}`;
const PLAN = word("docs/план.md", "docs/plan.md");
const TABS = "src/limits-tabs.tsx";

const code = `import { useState } from "react";

interface LimitsTabsProps {
  accounts: Account[];
}

/** One tab for each subscription. The layer behind the chosen one moves along. */
export function LimitsTabs({ accounts }: LimitsTabsProps) {
  const [selected, setSelected] = useState(accounts[0]?.id);
  return (
    <div role="tablist" className="tabs relative">
      {accounts.map(({ id, name }) => (
        <Tab key={id} isSelected={id === selected} onSelect={() => setSelected(id)}>
          {name}
        </Tab>
      ))}
    </div>
  );
}
`;

const plan = word(
  `# План на неделю

Сначала **шапка**, потом отступы. Код в \`${TABS}\`.

- [x] Собрать набор значков
- [ ] Показать на iPad

| Что | Когда |
| --- | --- |
| Шапка | вторник |
| Отступы | среда |
`,
  `# The plan for this week

First the **header**, then the spacing. The code is in \`${TABS}\`.

- [x] Put the icons together
- [ ] Show it on an iPad

| What | When |
| --- | --- |
| Header | Tuesday |
| Spacing | Wednesday |
`,
);

/** Files of every kind that an answer names, and one that has gone meanwhile. */
function before(core: MockCore) {
  deck(core, DECK);
  core.papers.put(`${PROJECT}/${TABS}`, { kind: "code", text: code });
  core.papers.put(`${PROJECT}/${PLAN}`, { kind: "markdown", text: plan });
  core.papers.made.add(`${PROJECT}/docs/draft.md`);
  core.papers.closed.set("/Users/me/.ssh/config", "secret");
  says(
    core,
    word(
      `Готово, презентация собрана заново: \`${DECK}\`.\n\nНа слайде 9 поправил отступы, код в \`${TABS}:8\`, порядок работ в ${PLAN}. Черновик docs/draft.md убрал, а доступ к серверу описан в ~/.ssh/config.\n\nДобавить на слайд 9 строку про iPad?`,
      `Done, the deck is put together anew: \`${DECK}\`.\n\nI corrected the spacing on slide 9, the code is in \`${TABS}:8\`, the order of work in ${PLAN}. I removed docs/draft.md, and the way to the server stands in ~/.ssh/config.\n\nShall I add a line about the iPad to slide 9?`,
    ),
  );
}

const BUDGET = `${DESKTOP}/${word("Смета декабря.xlsx", "December budget.xlsx")}`;
const RECORD = `${DESKTOP}/${word("Созвон, 24 декабря.wav", "Call, 24 December.wav")}`;
const PAGE = word("лендинг/index.html", "landing/index.html");
const FOLDER = word("лендинг", "landing");

const budget = (): Cell[][] => {
  const head = [word("Работа", "Work"), word("Часы", "Hours"), word("Ставка", "Rate"), word("Сумма", "Sum"), word("Готово", "Done")];
  const lines: [string, number, number, string][] = [
    [word("Шапка сайта", "Header of the site"), 12.5, 2400, "100%"],
    [word("Отступы и сетка", "Spacing and the grid"), 8, 2400, "100%"],
    [word("Набор значков", "The set of icons"), 21, 2400, "65%"],
    [word("Письма", "Letters"), 6, 2000, "20%"],
    [word("Проверка на iPad и iPhone", "Trying it on an iPad and an iPhone"), 4.5, 2000, "0%"],
  ];
  const number = (value: number) => value.toLocaleString(word("ru-RU", "en-US"));
  const end = (words: string): Cell => ({ text: words, end: true });
  const all = lines.reduce((sum, [, hours, rate]) => sum + hours * rate, 0);
  return [
    head.map((words): Cell => ({ text: words, bold: true, fill: "#1f3864", ink: "#ffffff" })),
    ...lines.map(([work, hours, rate, done]): Cell[] => [work, end(number(hours)), end(`${number(rate)} ₽`), end(`${number(hours * rate)} ₽`), end(done)]),
    [],
    [{ text: word("Итого", "All together"), bold: true, fill: "#ffe699" }, { text: "", fill: "#ffe699" }, { text: "", fill: "#ffe699" }, { text: `${number(all)} ₽`, bold: true, fill: "#ffe699", end: true }],
  ];
};

const landing = `<!doctype html><style>
  body { margin: 0; min-height: 100vh; font: 16px/1.5 system-ui; color: #1d1b2e; background: linear-gradient(160deg, #f2ecff, #fff 45%) }
  main { max-width: 34rem; margin: 0 auto; padding: 4rem 2rem }
  h1 { font-size: 2.6rem; line-height: 1.1; margin: 0 0 1rem; letter-spacing: -0.02em }
  a { display: inline-block; margin-top: 1.5rem; padding: .7rem 1.3rem; border-radius: .8rem; background: #6a4bd8; color: #fff }
</style><main><h1>${word("Все агенты в одном чате", "All your agents in one chat")}</h1><p>${word(
  "Claude Code, Codex и Antigravity работают вместе, а ты видишь всё сразу.",
  "Claude Code, Codex and Antigravity work together, and you see all of it at once.",
)}</p><a>${word("Скачать для Mac", "Download for Mac")}</a></main>`;

/** What else agents make: a table, a record, a page of the web, a folder. */
function others(core: MockCore) {
  core.papers.put(BUDGET, { kind: "table", size: 18_400, sheets: { [word("Работа", "Work")]: budget(), [word("Люди", "People")]: [["Claude"], ["Codex"]] } });
  core.papers.put(RECORD, { kind: "sound", size: 640_000, media: { type: "audio/wav", bytes: silence(42) } });
  core.papers.put(`${PROJECT}/${PAGE}`, { kind: "page", text: landing });
  core.papers.put(`${PROJECT}/${FOLDER}`, {
    kind: "folder",
    inside: [
      { name: word("картинки", "pictures"), kind: "folder", path: `${PROJECT}/${FOLDER}/pictures` },
      { name: "index.html", kind: "page", size: 4300, path: `${PROJECT}/${PAGE}` },
      { name: "style.css", kind: "code", size: 2100, path: `${PROJECT}/${FOLDER}/style.css` },
      { name: word("обложка.png", "cover.png"), kind: "picture", size: 318_000, path: `${PROJECT}/${FOLDER}/cover.png` },
      { name: word("тексты.md", "texts.md"), kind: "markdown", size: 1800, path: `${PROJECT}/${FOLDER}/texts.md` },
    ],
  });
  says(
    core,
    word(
      `Лендинг собран, страница в ${PAGE}, всё остальное рядом, в \`${FOLDER}/\`.\n\nСмета: \`${BUDGET}\`. Запись с созвона: \`${RECORD}\`.`,
      `The landing page is ready, it is in ${PAGE}, everything else lies beside it, in \`${FOLDER}/\`.\n\nThe budget: \`${BUDGET}\`. The record of the call: \`${RECORD}\`.`,
    ),
  );
}

/** The mouse comes to a name and rests there. */
async function pointAt(page: Page, name: string) {
  // A name can go over two lines.
  const { x, y } = await nameIn(page, name).evaluate((one) => one.getClientRects()[0]!.toJSON());
  await page.mouse.move(8, 500);
  await page.mouse.move(x + 40, y + 10, { steps: 4 });
  await expect(page.locator("[data-preview]")).toBeVisible();
}

/** What agents have made, opened beside the chat or over it. */
export const paperScenes: Scene[] = [
  {
    name: "paper",
    path: "/chat/safari",
    before,
    act: async (page) => {
      await nameIn(page, word("Обзор недели", "Week in review")).click();
      await allDrawn(seenIn(page));
    },
  },
  {
    name: "paper-code",
    path: "/chat/safari",
    before,
    act: async (page) => {
      await nameIn(page, "limits-tabs.tsx:8").click();
      await expect(seenIn(page).locator('[data-line="8"] .text-code-word').first()).toBeVisible();
    },
  },
  {
    name: "paper-text",
    path: "/chat/safari",
    before,
    act: async (page) => {
      await nameIn(page, word("план.md", "plan.md")).click();
      await expect(seenIn(page).getByRole("table")).toBeVisible();
    },
  },
  {
    name: "paper-asks",
    path: "/chat/safari",
    before,
    act: async (page, core) => {
      const name = nameIn(page, word("Обзор недели", "Week in review"));
      await expect(name).toBeVisible();
      core.papers.closed.set(DECK, "asks");
      await name.click();
      await expect(seenIn(page).getByRole("heading", { name: "macOS" })).toBeVisible();
    },
  },
  {
    name: "paper-preview",
    path: "/chat/safari",
    only: "desktop",
    before,
    act: async (page) => {
      await pointAt(page, word("Обзор недели", "Week in review"));
      const preview = page.locator("[data-preview]");
      for (let turn = 0; turn < 8; turn += 1) await preview.getByRole("button", { name: word("Следующая страница", "Next page") }).click();
      await allDrawn(preview);
    },
  },
  {
    name: "paper-preview-code",
    path: "/chat/safari",
    only: "desktop",
    before,
    act: async (page) => {
      await pointAt(page, "limits-tabs.tsx:8");
      await expect(page.locator("[data-preview] .text-code-word").first()).toBeVisible();
    },
  },
  {
    name: "papers-of-chat",
    path: "/chat/safari",
    before(core) {
      before(core);
      others(core);
    },
    act: async (page) => {
      await page.getByRole("button", { name: word("Файлы чата", "Files of this chat") }).click();
      await expect(page.getByRole("listitem").filter({ hasText: BUDGET.split("/").at(-1) })).toBeVisible();
    },
  },
  {
    name: "paper-table",
    path: "/chat/safari",
    before: others,
    act: async (page) => {
      await nameIn(page, BUDGET.split("/").at(-1)!).click();
      await seenIn(page).getByRole("cell", { name: word("Набор значков", "The set of icons") }).click();
    },
  },
  {
    name: "paper-web",
    path: "/chat/safari",
    before: others,
    act: async (page) => {
      await nameIn(page, "index.html").click();
      await expect(seenIn(page).locator("iframe").contentFrame().getByRole("heading")).toBeVisible();
    },
  },
  {
    name: "paper-folder",
    path: "/chat/safari",
    before: others,
    act: async (page) => {
      await nameIn(page, FOLDER).click();
      await expect(seenIn(page).getByRole("button", { name: "index.html" })).toBeVisible();
    },
  },
  {
    name: "paper-sound",
    path: "/chat/safari",
    before: others,
    act: async (page) => {
      await nameIn(page, RECORD.split("/").at(-1)!).click();
      await expect.poll(() => seenIn(page).locator("audio").evaluate((one: HTMLAudioElement) => one.duration)).toBeGreaterThan(40);
    },
  },
  {
    name: "paper-window",
    path: `/f/safari/${Buffer.from(DECK).toString("base64url")}?at=9`,
    only: "desktop",
    size: { width: 860, height: 760 },
    before(core) {
      before(core);
      core.app = { atLogin: false };
    },
    act: async (page) => {
      await allDrawn(seenIn(page).or(page.locator("body")));
      await page.getByRole("button", { name: word("Написать о странице 9", "Write about page 9") }).click();
    },
  },
];
