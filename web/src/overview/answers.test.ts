import { describe, expect, it } from "vitest";
import type { Chat, Item } from "@/api/types";
import { type Answer, messagesOf, whomOf, withAnswered } from "./answers";

const answer = (id: string, about: string, words: string, to: string[]): Answer => ({ id, list: "check", about, words, to });

describe("what the person says to finished work", () => {
  it("is one message for everybody who gets the same, each line quoted over the words", () => {
    const all = [
      answer("a", "Открой настройки на телефоне", "Кнопка уезжает\n\nпод клавиатуру ", ["claude"]),
      answer("b", "Оставляем анимацию?", "Да", ["claude"]),
      answer("c", "Проверь письмо", "Не пришло", ["codex"]),
    ];
    expect(messagesOf(all)).toEqual([
      { to: ["claude"], text: "> Открой настройки на телефоне\nКнопка уезжает\nпод клавиатуру\n\n> Оставляем анимацию?\nДа" },
      { to: ["codex"], text: "> Проверь письмо\nНе пришло" },
    ]);
    expect(messagesOf([])).toEqual([]);
  });

  it("stays under its line when a new overview comes without that line", () => {
    const line = { id: "b", text: "Проверь письмо", done: false };
    const all = [answer("a", "Открой настройки", "Не так", ["claude"]), { ...answer("c", "Когда?", "Потом", ["claude"]), list: "decide" as const }];
    expect(withAnswered([line], "check", all).map(({ id, text }) => [id, text])).toEqual([["b", "Проверь письмо"], ["a", "Открой настройки"]]);
    expect(withAnswered([], "decide", all).map(({ id }) => id)).toEqual(["c"]);
  });

  it("goes to whoever has said the line, or else to the last one who has spoken", () => {
    const chat = { members: [{ id: "claude" }, { id: "codex" }] } as Chat;
    const line = (by?: string): Item => ({ id: "a", text: "", done: false, by });
    expect(whomOf(chat, line("codex"))).toEqual(["codex"]);
    expect(whomOf(chat, line("gone"), "claude")).toEqual(["claude"]);
    expect(whomOf(chat, line(), "codex")).toEqual(["codex"]);
    expect(whomOf(chat, line(), "gone")).toEqual(["claude", "codex"]);
  });
});
