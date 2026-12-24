import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { allDrawn, deck, DESKTOP, nameIn, PROJECT, says, seenIn } from "./paper-steps.ts";
import { expect } from "./setup.ts";

interface Scene {
  name: string;
  path: string;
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
];
