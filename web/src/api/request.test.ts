import { afterEach, expect, it, vi } from "vitest";
import { isHeldBack } from "@/state/luggage";
import { request } from "./request";

afterEach(() => void vi.unstubAllGlobals());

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
