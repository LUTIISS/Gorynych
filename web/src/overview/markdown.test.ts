import { describe, expect, it } from "vitest";
import type { Brief } from "@/api/types";
import { asMarkdown } from "./markdown";

const nothing: Brief = { about: "", stands: "", left: [], done: [], decided: [], seq: 0 };
const item = (text: string, done = false) => ({ id: text, text, done });

describe("the overview of a chat as Markdown", () => {
  it("can be read by somebody who has never seen the chat", () => {
    const brief: Brief = {
      ...nothing,
      about: "Вход без пароля.",
      stands: "Ждёт ключ для писем",
      outcome: "Вход готов, письма ещё не уходят.",
      check: [item("Открыть вход на телефоне", true)],
      decide: [item("Когда отключить пароль?")],
      left: [item("Добавить ключ"), item("Проверить на iPhone", true)],
      done: [item("Ссылка приходит на почту")],
      decided: [item("Пароль не оставляем, иначе пути будет два")],
    };
    const traces = {
      branch: "feature/login",
      commits: [{ hash: "1a2b3c4", subject: "Вход по ссылке", at: "2026-12-24T10:00:00Z", seq: 3 }],
      loose: 2,
      pull: { number: 41, url: "https://github.com/studio/site/pull/41" },
      worked: 600,
    };
    expect(asMarkdown({ title: "Вход", brief, traces })).toBe(`# Вход

Вход без пароля.

**Ждёт ключ для писем**

Вход готов, письма ещё не уходят.

## Проверить

- [x] Открыть вход на телефоне

## Решить

- Когда отключить пароль?

## Дальше

- [ ] Добавить ключ
- [x] Проверить на iPhone

## Сделано

- Ссылка приходит на почту

## Решили

- Пароль не оставляем, иначе пути будет два

## Что изменилось

- [Пул-реквест #41](https://github.com/studio/site/pull/41)
- Ветка \`feature/login\`
- \`1a2b3c4\` Вход по ссылке
- 2 файла без коммита`);
  });

  it("has no empty headings", () => {
    const traces = { branch: "main", commits: [], loose: 0, worked: 600 };
    expect(asMarkdown({ title: "Вход", brief: { ...nothing, about: "Вход без пароля." }, traces })).toBe("# Вход\n\nВход без пароля.");
    expect(asMarkdown({ title: "Вход", brief: nothing, traces: undefined })).toBe("# Вход");
  });
});
