import { describe, expect, it } from "vitest";
import type { ChatEvent, EventBody } from "@/api/types";
import { buildThread, type Round } from "@/thread/rounds";
import { isAnswered, outcomeOf, saidIn, wholeRound } from "./copies";

let seq = 0;
const add = (body: EventBody, memberId?: string): ChatEvent => ({ seq: ++seq, chatId: "c", memberId, at: "2026-12-24T10:00:00Z", body });
const answer = (memberId: string, text: string) => add({ kind: "answer", text }, memberId);
const tool = (memberId: string) => add({ kind: "tool", id: `${seq}`, name: "Правка", title: "a.ts", failed: false }, memberId);
const end = (memberId: string) => add({ kind: "turn", status: "done" }, memberId);
const round = (...events: ChatEvent[]) => buildThread(events).parts[0] as Round;
const names: Record<string, string> = { a: "Claude", b: "Codex" };
const name = (id: string) => names[id]!;

describe("copying what was said", () => {
  it("takes all words of one answer and none of its actions", () => {
    const { lanes } = round(
      add({ kind: "user", text: "Почини", to: ["a", "b"] }),
      answer("a", "Смотрю.\n"),
      tool("a"),
      answer("b", "Чужое"),
      answer("a", "**Готово.**"),
      add({ kind: "note", text: "Разговор сжат" }, "a"),
      end("a"),
    );
    expect(saidIn(lanes[0]!)).toBe("Смотрю.\n\n**Готово.**");
  });

  it("knows the outcome from what was said on the way there", () => {
    const words = (...events: ChatEvent[]) => outcomeOf(round(add({ kind: "user", text: "Почини", to: ["a"] }), ...events, end("a")).lanes[0]!);
    expect(words(answer("a", "Смотрю."), tool("a"), answer("a", "Правлю."), tool("a"), answer("a", "Готово."), answer("a", "И тест."))).toBe(
      "Готово.\n\nИ тест.",
    );
    // An action at the very end says nothing, so the words before it are still the last ones.
    expect(words(answer("a", "Смотрю."), tool("a"), answer("a", "Готово."), tool("a"))).toBe("Готово.");
    // There is nothing to leave out.
    expect(words(tool("a"), answer("a", "Готово."))).toBeUndefined();
    expect(words(answer("a", "Готово."), tool("a"))).toBeUndefined();
    expect(words(answer("a", "Просто ответ."))).toBeUndefined();
  });

  it("puts the question over all answers, each with the name of who has given it", () => {
    const whole = round(
      add({ kind: "user", text: "Почему <b>\n\nпусто?", to: ["a", "b"], files: [{ id: "f", name: "корзина.png", size: 1 }] }),
      answer("b", "Второй"),
      answer("a", "*Первый*"),
      end("a"),
      end("b"),
    );
    const { text, html } = wholeRound(whole, name);
    expect(text).toBe("> Почему <b>\n>\n> пусто?\n> корзина.png\n\n**Claude**\n\n*Первый*\n\n**Codex**\n\nВторой");
    expect(html).toBe(
      "<blockquote><p>Почему &#60;b&#62;<br><br>пусто?<br>корзина.png</p></blockquote>" +
        "<p><strong>Claude</strong></p><p><em>Первый</em></p><p><strong>Codex</strong></p><p>Второй</p>",
    );
  });

  it("leaves out who has said nothing, and is not offered before somebody has answered", () => {
    const asked = add({ kind: "user", text: "Ну?", to: ["a", "b"] });
    expect(isAnswered(round(asked, tool("a"), end("a")))).toBe(false);
    const whole = round(asked, answer("a", "Да"), end("a"), end("b"));
    expect(isAnswered(whole)).toBe(true);
    expect(wholeRound(whole, name).text).not.toContain("Codex");
    // A check is no question of the person.
    const relay = add({ kind: "relay", what: "check", text: "Проверь", to: ["b"], of: ["a"], round: 1, rounds: 2 }, "a");
    expect(isAnswered(round(relay, answer("b", "Хорошо"), end("b")))).toBe(false);
  });
});
