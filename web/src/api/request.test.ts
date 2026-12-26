import { afterEach, expect, it, vi } from "vitest";
import { isHeldBack } from "@/state/luggage";
import { addTree, removeTree } from "./calls";
import { request } from "./request";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("keeps the page from being loaded anew until the Mac has answered a change, and not for a mere question", async () => {
  let answer = (_response: Response) => {};
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (answer = resolve)));
  const change = request("PATCH", "/api/chats/c1", { body: { title: "Другое имя" } });
  expect(isHeldBack()).toBe(true);
  answer(Response.json({}));
  await change;
  expect(isHeldBack()).toBe(false);

  const refused = request("DELETE", "/api/chats/c1");
  expect(isHeldBack()).toBe(true);
  answer(Response.json({ code: "refused", problem: "Такого чата нет" }, { status: 400 }));
  await expect(refused).rejects.toThrow("Такого чата нет");
  expect(isHeldBack()).toBe(false);

  const question = request("GET", "/api/skills");
  expect(isHeldBack()).toBe(false);
  answer(Response.json([]));
  await question;
});

it("waits for a working copy as long as git may take for one, when it comes as well as when it goes", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({})));
  const patience = vi.spyOn(AbortSignal, "timeout");
  await addTree("p1", "side");
  await removeTree("p1", "/site-trees/side");
  expect(patience.mock.calls).toEqual([[20 * 60_000], [20 * 60_000]]);
});
