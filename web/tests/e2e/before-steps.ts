import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";

/** What a folder looks like after an hour of work of several: some of it goes back by itself, some only by hand, some not at all. */
export function layMany(core: MockCore, chatId = "safari") {
  const codex = core.chat(chatId).members[1]!;
  core.before.lay(
    chatId,
    [
      { name: "src/limits-tabs.tsx" },
      { name: "src/tabs/highlight.css", how: "goes" },
      { name: "src/tabs/old-highlight.ts", how: "returns" },
      { name: "pnpm-lock.yaml", byCommand: true },
      { name: "src/settings/pages.tsx", how: "lines", by: [{ who: "member", memberId: codex.id }] },
      { name: "src/index.css", by: [{ who: "you" }, { who: "chat", chatId: "video", title: core.chat("video").title }] },
      { name: "shots/tabs.mov", but: "large" },
      { name: ".claude/settings.json", but: "order" },
    ],
    { others: 3, commits: 2 },
  );
}

export const wantsFiles = (page: Page) =>
  page.getByRole("checkbox", { name: word("Вернуть файлы, какими они были до этого сообщения", "Put files back to how they were before this message") });

export const wantsFilesOfWay = (page: Page) =>
  page.getByRole("checkbox", { name: word("Вернуть файлы, какими они были в этом варианте", "Put files back to how they were in this version") });

/** One of the list. Its name goes on with what becomes of it. */
export const file = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name }).getByRole("checkbox");

export const filesDialog = (page: Page) => page.getByRole("dialog", { name: word("Файлы до этого сообщения", "Files before this message") });
