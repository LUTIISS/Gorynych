import type { Chat, ChatEvent } from "../../src/api/types.ts";
import { expect, test } from "./desk.ts";
import { begin, connect } from "./steps.ts";

test("a task on the slate of the companion becomes a chat, and the core says of its question whether one may say yes to it from there", async ({
  page,
  desk,
  viewport,
}) => {
  test.skip(viewport!.width < 700, "only a Mac has a desktop");
  await connect(page, desk);
  await begin(page, desk, ["Claude Основная"], "Кодовое слово: сова");
  await page.goto(`${desk.url}/slate`);
  const task = page.getByRole("textbox", { name: "Что сделать?" });
  const first = page.getByRole("list", { name: "Что сейчас в чатах" }).getByRole("button").first();
  const ask = async <T>(path: string) => (await page.request.get(`${desk.url}/api/${path}`)).json() as Promise<T>;
  for (const [command, light] of [["git push origin fix-login", true], ["git push --force origin main", undefined]] as const) {
    await expect(task).toHaveValue("");
    await task.fill(`выполни: ${command}`);
    await task.press("Enter");
    await expect(first).toContainText("Claude ждёт ответа");
    const { chats } = await ask<{ chats: Chat[] }>("state");
    const [waiting] = chats.filter(({ members }) => members.some(({ state }) => state === "waiting"));
    const { events } = await ask<{ events: ChatEvent[] }>(`chats/${waiting!.id}/events`);
    const question = events.map(({ body }) => body).find((body) => body.kind === "ask")!;
    expect(question, command).toMatchObject({ detail: command });
    expect(question.light, command).toBe(light);
    await page.request.post(`${desk.url}/api/asks/${encodeURIComponent(question.id)}`, { data: { allow: false }, headers: { "x-gorynych": "1" } });
    await expect(first).not.toContainText("ждёт ответа");
  }
});
