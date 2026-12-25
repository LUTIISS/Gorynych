import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Digest, Item } from "@/api/types";
import { change, data } from "@/state/data";
import type { SheetChange } from "@/api/calls";
import { digests, make } from "./digest";

const edit = (projectId: string, change: SheetChange) => digests.linesOf(projectId).edit(change);

const line = (id: string, text: string, more: Partial<Item> = {}): Item => ({ id, text, done: false, ...more });
const digest = (more: Partial<Digest> = {}): Digest => ({ at: "2026-12-24T09:00:00Z", lately: [], next: [], remember: [], ...more });

/** What the page has asked the Mac, and a way to answer it whenever the test wants. */
interface Asked {
  method: string;
  body: any;
  answer(digest: Digest): void;
}
let asked: Asked[] = [];
/** Every test has a project of its own, because what is on its way outlives a test. */
let count = 0;
let project = "";

const held = () => data.get().digests[project]!;
/** The stream has brought this. */
const push = (digest: Digest) => change(({ digests }) => ({ digests: { ...digests, [project]: digest } }));
const settled = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  asked = [];
  project = `p${(count += 1)}`;
  vi.stubGlobal("fetch", (_path: string, { method, body }: { method: string; body: string }) => {
    return new Promise((resolve) => {
      const answer = (digest: Digest) => resolve({ status: 200, text: async () => JSON.stringify(digest) });
      asked.push({ method, body: JSON.parse(body), answer });
    });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("news about an overview that come by two ways", () => {
  it("are not undone by an answer that comes after something newer", async () => {
    push(digest({ next: [line("n1", "Поднять версию")] }));
    edit(project, { do: "change", id: "n1", done: true });
    await settled();
    // This change, and then another one from the phone.
    push(digest({ next: [line("n1", "Поднять версию", { done: true })] }));
    push(digest({ next: [line("n1", "Поднять версию", { done: true }), line("n2", "Собрать")] }));
    asked[0]!.answer(digest({ next: [line("n1", "Поднять версию", { done: true })] }));
    await settled();
    expect(held().next.map(({ text }) => text)).toEqual(["Поднять версию", "Собрать"]);
  });

  it("are taken from the answer when the stream has said nothing", async () => {
    push(digest());
    void make(project);
    await settled();
    asked[0]!.answer(digest({ making: true }));
    await settled();
    expect(held().making).toBe(true);
  });

  it("do not lose the sign that a new one is being written: the answer to a change says nothing about it", async () => {
    push(digest({ making: true, next: [line("n1", "Поднять версию")] }));
    edit(project, { do: "change", id: "n1", done: true });
    await settled();
    asked[0]!.answer(digest({ next: [line("n1", "Поднять версию", { done: true })] }));
    await settled();
    expect(held()).toMatchObject({ making: true, next: [{ done: true }] });
  });
});

describe("changes on their way to the Mac", () => {
  it("go one after another, so that the lines keep the order they were written in", async () => {
    push(digest());
    edit(project, { do: "add", list: "next", text: "Поднять версию" });
    edit(project, { do: "add", list: "next", text: "Собрать" });
    await settled();
    expect(asked).toHaveLength(1);
    const first = line("n1", "Поднять версию", { byHand: true });
    asked[0]!.answer(digest({ next: [first] }));
    await settled();
    expect(asked.map(({ body }) => body.text)).toEqual(["Поднять версию", "Собрать"]);
    asked[1]!.answer(digest({ next: [first, line("n2", "Собрать", { byHand: true })] }));
    await settled();
    expect(held().next).toHaveLength(2);
  });
});
