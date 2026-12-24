import { describe, expect, it } from "vitest";
import type { Chat, Live, Member } from "@/api/types";
import { lineOf } from "./line";

const member = (id: string, provider: Member["provider"], state: Member["state"]): Member => ({
  id,
  chatId: "c",
  accountId: `${provider}/own`,
  provider,
  accountName: "Основная",
  mode: "auto",
  state,
  queued: 0,
});
const chat = (...members: Member[]) => ({ id: "c", members }) as Chat;
const live = (memberId: string, more: Partial<Live>): Record<string, Live> => ({
  [memberId]: { chatId: "c", memberId, block: 0, text: "", ...more },
});

describe("the line about what goes on", () => {
  const claude = member("a", "claude", "working");

  it("is the last one that is being written, without signs", () => {
    expect(lineOf(chat(claude), live("a", { text: "Сначала.\n\n## Смотрю `upload.ts`\n" }))).toBe("Смотрю upload.ts");
  });

  it("is the command while one runs, whatever was written before it", () => {
    const tool = { id: "1", name: "Команда", title: "pnpm test" };
    expect(lineOf(chat(claude), live("a", { text: "Проверяю", tool }))).toBe("pnpm test");
  });

  it("names who it is when there are several", () => {
    const codex = member("b", "codex", "working");
    expect(lineOf(chat(claude, codex), live("b", { text: "Готовлю" }))).toBe("Codex: Готовлю");
  });

  it("is not there before anybody has said anything, and nothing of those who are done", () => {
    expect(lineOf(chat(claude), {})).toBeUndefined();
    expect(lineOf(chat(member("a", "claude", "idle")), live("a", { text: "Старое" }))).toBeUndefined();
  });
});
