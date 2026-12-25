import { expect, test } from "vitest";
import { seenOf } from "@/thread/action";

test("the line of a command has what the agent says that it is for, and the command itself lies under it", () => {
  const command = { name: "Команда", title: "cd web && pnpm test", about: "Run the tests of the page" };
  const words = "Run the tests of the page";
  expect(seenOf(command)).toEqual({ words, under: "cd web && pnpm test", isRepeated: false });
  // With its lines, as it was run.
  const whole = "cd web &&\n  pnpm test";
  expect(seenOf({ ...command, whole })).toEqual({ words, under: whole, isRepeated: false });
});

test("a command that nobody has said anything about can be read as a whole and taken along as well", () => {
  const seen = (title: string, whole?: string) => seenOf({ name: "Command", title, whole });
  expect(seen("pnpm test")).toEqual({ words: "pnpm test", under: "pnpm test", isRepeated: true });
  const script = "cat <<EOF\na\nEOF";
  expect(seen("cat <<EOF…", script)).toEqual({ words: "cat <<EOF…", under: script, isRepeated: true });
  expect(seen("").under).toBeUndefined();
});

test("where the line says everything nothing lies under it, and what a helper was told is not lost", () => {
  expect(seenOf({ name: "Чтение", title: "src/app.tsx" })).toEqual({ words: "src/app.tsx", under: undefined, isRepeated: false });
  const whole = "Посмотри, почему вход не работает";
  expect(seenOf({ name: "Помощник", title: "Найти ошибку", whole })).toEqual({ words: "Найти ошибку", under: whole, isRepeated: false });
  const file = { name: "Файл для тебя", title: "look/a.png", about: "Вот экран" };
  expect(seenOf(file)).toEqual({ words: "Вот экран", under: "look/a.png", isRepeated: false });
});
