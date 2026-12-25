import { beforeEach, expect, it, vi } from "vitest";
import * as calls from "@/api/calls";
import type { Bounds } from "@/api/types";
import { inForce } from "@/bounds/bounds";
import { boundsSettled, changeBounds } from "./bounds";
import { change, data } from "./data";
import { newChatDraft } from "./new-chat";
import { notice } from "./notice";
import { emptyData } from "./reduce";

/** What the Mac was told, each with a way to answer. */
const sent: { bounds: Bounds; of?: string; answer(problem?: Error): void }[] = [];
const known = () => data.get().bounds;
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  sent.length = 0;
  notice.set(null);
  data.set(emptyData);
  vi.spyOn(calls, "saveBounds").mockImplementation(
    (bounds, of) => new Promise((resolve, reject) => sent.push({ bounds, of, answer: (problem) => (problem ? reject(problem) : resolve({})) })),
  );
});

it("the Mac hears one choice at a time, and the last one in the end", async () => {
  const first = changeBounds("projects/site", { finish: "files" });
  void changeBounds("projects/site", { finish: "commit" });
  const last = changeBounds("projects/site", { finish: "draft", words: "Миграции не трогай" });
  expect(sent.map(({ bounds, of }) => [bounds.finish, of])).toEqual([["files", "projects/site"]]);
  let isSettled: boolean | undefined;
  void boundsSettled().then((yes) => (isSettled = yes));
  sent[0]!.answer();
  await settle();
  expect(sent).toHaveLength(2);
  expect(sent[1]!.bounds).toEqual({ finish: "draft", words: "Миграции не трогай" });
  expect([isSettled, known().projects.site], "a message waits until then").toEqual([undefined, undefined]);
  sent[1]!.answer();
  expect(await Promise.all([first, last])).toEqual([true, true]);
  await settle();
  expect([isSettled, known().projects.site]).toEqual([true, { finish: "draft", words: "Миграции не трогай" }]);
  expect(await boundsSettled()).toBe(true);
});

it("what the Mac refuses is taken back, and nobody goes further than the page says", async () => {
  const told = changeBounds("chats/menu", { finish: "ready" });
  const settled = boundsSettled();
  sent[0]!.answer(new Error("Нет такого чата"));
  expect([await told, await settled]).toEqual([false, false]);
  expect(known().chats).toEqual({});
  expect(notice.get()?.text).toMatch(/^Границы не сохранились/);
  // The next one begins anew.
  void changeBounds("chats/menu", { finish: "commit" });
  expect(sent[1]!.bounds).toEqual({ finish: "commit" });
  sent[1]!.answer();
  await settle();
});

it("a line can be left to the place above", async () => {
  change(() => ({ bounds: { everywhere: { finish: "commit" }, projects: {}, chats: { menu: { finish: "ready", words: "а" } } } }));
  void changeBounds("chats/menu", { finish: undefined });
  expect(sent[0]!.bounds).toEqual({ words: "а" });
  sent[0]!.answer();
  await settle();
  expect(inForce(["chats/menu", "everywhere"], (place) => (place === "everywhere" ? known().everywhere : known().chats.menu!)).finish).toBe("commit");
});

it("in the form of a new chat they wait for the chat", async () => {
  expect(await changeBounds("new", { finish: "branch" })).toBe(true);
  expect(newChatDraft.get().bounds).toEqual({ finish: "branch" });
  expect(sent).toHaveLength(0);
});
