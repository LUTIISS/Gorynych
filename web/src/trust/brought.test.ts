import { expect, test } from "vitest";
import type { BroughtKind, BroughtThing } from "@/api/types";
import { graveOf, placeIn, question, sumUp, titleOf } from "./brought";

const thing = (kind: BroughtKind, name: string, more: Partial<BroughtThing> = {}): BroughtThing => ({
  of: "claude",
  kind,
  name,
  what: "x",
  file: "/p/.claude/settings.json",
  isNew: true,
  isGrave: false,
  ...more,
});

test("one of a kind has its name, and several are counted", () => {
  expect(sumUp([thing("server", "docs"), thing("hook", "Stop")])).toBe("хук и сервер «docs»");
  expect(sumUp([thing("hook", "Stop"), thing("hook", "SessionStart"), thing("server", "a"), thing("server", "b"), thing("variables", "")])).toBe("2 хука, 2 сервера и переменные");
  expect(sumUp(Array.from({ length: 5 }, () => thing("skill", "ship")))).toBe("5 скиллов");
  expect(sumUp([thing("skill", "ship"), thing("helper", "apiKeyHelper"), thing("unreadable", "config.toml")])).toBe(
    "команда «apiKeyHelper», скилл «ship» и файл, который не читается",
  );
});

test("the question says what is new, and calls only that a command which is one", () => {
  expect(question([thing("hook", "Stop")])).toBe("Этот проект приносит команды, которые запускаются сами: хук. Пока работаем без них.");
  expect(question([thing("rights", "allow"), thing("settings", "sandbox")])).toBe(
    "Этот проект меняет правила для агентов: права без вопроса и настройки. Пока работаем без этого.",
  );
  // What was allowed is not told again.
  expect(question([thing("hook", "Stop"), thing("server", "docs", { isNew: false })])).toBe("В командах проекта новое: хук. Пока работаем без всех.");
});

test("a hook is called by its moment, and one that nobody knows here keeps its name", () => {
  expect(titleOf(thing("hook", "SessionStart"))).toBe("Хук в начале разговора");
  expect(titleOf(thing("hook", "PreToolUse: Bash|Edit"))).toBe("Хук перед действием Bash|Edit");
  expect(titleOf(thing("hook", "PreToolUse"))).toBe("Хук перед каждым действием");
  expect(titleOf(thing("hook", "TeammateIdle: x: y"))).toBe("Хук TeammateIdle: x: y");
  for (const kind of ["hook", "helper", "rights"] as const) expect(titleOf(thing(kind, "constructor"))).toMatch(/^[А-Я][а-я]+ constructor$/);
  expect(titleOf(thing("rights", "allow"))).toBe("Можно без вопроса");
  expect(titleOf(thing("server", "allow"))).toBe("Сервер allow");
  expect(titleOf(thing("rights", "sandbox_mode"))).toBe("Права sandbox_mode");
  expect(titleOf(thing("variables", "ANTHROPIC_BASE_URL"))).toBe("Переменная ANTHROPIC_BASE_URL");
});

test("what is worse than a command says why", () => {
  expect(graveOf(thing("hook", "PermissionRequest", { isGrave: true }))).toBe("Если разрешить, хук будет отвечать агентам вместо тебя.");
  expect(graveOf(thing("variables", "ANTHROPIC_BASE_URL", { isGrave: true }))).toBe("Если разрешить, разговор пойдёт через чужой адрес.");
  expect(graveOf(thing("variables", "ANTHROPIC_BASE_URL", { isGrave: true, isNew: false }))).toBe("Разговор идёт через чужой адрес.");
  expect(graveOf(thing("hook", "Stop"))).toBeUndefined();
});

test("a file is named as one sees it from the folder", () => {
  expect(placeIn("/p", "/p/.mcp.json")).toBe(".mcp.json");
  expect(placeIn("/p", "/project/.mcp.json")).toBe("/project/.mcp.json");
});
