import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Begun } from "@/api/types";
import type { Outgoing } from "./outbox";

interface Asked {
  what: string;
  body: Record<string, unknown> & { key?: string; text?: string };
}

/** A pretended Mac behind the requests of the page. */
let mac: { said: string[]; asked: Asked[]; isGone: boolean; refusal?: string; slow?: string; begunIs?: "over" | "elsewhere" };

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  mac = { said: [], asked: [], isGone: false };
  const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal("fetch", async (path: string, { method = "GET", body }: RequestInit) => {
    const told = body ? JSON.parse(body as string) : {};
    mac.asked.push({ what: `${method} ${path}`, body: told });
    if (mac.isGone) throw new TypeError("Failed to fetch");
    // Whoever does not wait for it would arrive first.
    if (told.text && told.text === mac.slow) await new Promise((resolve) => setTimeout(resolve, 100));
    if (path.startsWith("/api/begun/") && mac.begunIs) return answer({ code: mac.begunIs, problem: "" }, 409);
    if (!path.endsWith("/messages")) return answer({ id: path.split("/").at(-1), at: "", ...told });
    if (mac.refusal) return answer({ code: "refused", problem: mac.refusal }, 422);
    mac.said.push(told.text);
    return answer({ seq: 10 + mac.said.length });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const page = async () => ({ ...(await import("./send")), ...(await import("./data")) });
const states = (outbox: Outgoing[]) => outbox.map(({ text, status }) => `${text}: ${status}`);

/** One that the iPhone could not send. */
const left: Begun = {
  id: "k",
  chatId: "c",
  words: "Не ушло",
  choice: { kind: "unsent", to: ["a"], missing: ["смета.pdf"] },
  version: { page: "phone", change: 1 },
  at: "",
  device: "iPhone",
};

describe("a message when the Mac cannot be reached", () => {
  it("waits, and goes by itself and in its order when it is back", async () => {
    const { sendMessage, data } = await page();
    mac.isGone = true;
    void sendMessage("c", "Первое", ["a"]);
    await pass(0);
    void sendMessage("c", "Второе", ["a"]);
    await pass(0);
    expect(states(data.get().outbox)).toEqual(["Первое: away", "Второе: waiting"]);
    mac.isGone = false;
    await pass(2000);
    expect(mac.said).toEqual(["Первое", "Второе"]);
    expect(states(data.get().outbox)).toEqual(["Первое: sent", "Второе: sent"]);
  });

  it("does not wait any longer than until the Mac tells how everything is", async () => {
    const { sendMessage, data } = await page();
    mac.isGone = true;
    for (const text of ["Первое", "Второе", "Третье"]) void sendMessage("c", text, ["a"]);
    await pass(60_000);
    Object.assign(mac, { isGone: false, slow: "Первое" });
    data.set({ ...data.get(), digestsAsOf: 1 });
    await pass(100);
    expect(mac.said).toEqual(["Первое", "Второе", "Третье"]);
    expect(new Set(mac.asked.filter(({ body }) => body.text === "Первое").map(({ body }) => body.key)).size).toBe(1);
  });

  it("never goes by itself after ten minutes, only with a press", async () => {
    const { sendMessage, sendAgain, data } = await page();
    mac.isGone = true;
    void sendMessage("c", "Вчерашнее", ["a"]);
    await pass(11 * 60_000);
    const [message] = data.get().outbox;
    expect(message).toMatchObject({ status: "failed", problem: "Связи не было слишком долго." });
    mac.isGone = false;
    data.set({ ...data.get(), digestsAsOf: 1 });
    await pass(60_000);
    expect(mac.said).toEqual([]);
    void sendAgain(message!);
    await pass(0);
    expect(mac.said).toEqual(["Вчерашнее"]);
  });

  it("can be put away, and does not hold up the next one", async () => {
    const { sendMessage, discard, data } = await page();
    mac.isGone = true;
    void sendMessage("c", "Не нужно", ["a"]);
    void sendMessage("c", "Нужно", ["a"]);
    await pass(0);
    discard(data.get().outbox[0]!.key);
    mac.isGone = false;
    await pass(2000);
    expect(mac.said).toEqual(["Нужно"]);
  });
});

describe("a message that the Mac does not want", () => {
  it("says so at once, goes only with a press, and waits on the Mac for every device", async () => {
    const { sendMessage, data } = await page();
    mac.refusal = "Чат в корзине";
    void sendMessage("c", "Никому", ["a"], { begun: "draft" });
    await pass(0);
    expect(data.get().outbox).toMatchObject([{ status: "failed", problem: "Чат в корзине", kept: true }]);
    const { key } = data.get().outbox[0]!;
    const [, kept, ended] = mac.asked;
    const choice = { kind: "unsent", to: ["a"], problem: "Чат в корзине" };
    expect(kept).toMatchObject({ what: `PUT /api/begun/${key}`, body: { words: "Никому", choice } });
    expect(ended!.what, "it is no draft of the field any more").toBe("DELETE /api/begun/draft");
    await pass(60_000);
    expect(mac.said).toEqual([]);
  });
});

describe("a message that takes the place of an earlier one", () => {
  it("still does so when it was not delivered and is sent from another device", async () => {
    const { sendMessage, sendAgain, data } = await page();
    mac.refusal = "На диске нет места";
    void sendMessage("c", "Иначе", ["a"], { instead: 5, way: "old" });
    await pass(0);
    const [, { body }] = mac.asked as [Asked, Asked];
    expect(body.choice).toMatchObject({ kind: "unsent", instead: 5, way: "old" });
    // The Mac hands it to the other one as it was kept.
    mac.refusal = undefined;
    data.set({ ...data.get(), ready: true, outbox: [], begun: [{ ...left, choice: body.choice as Begun["choice"] }] });
    void sendAgain(data.get().outbox[0]!);
    await pass(0);
    expect(mac.asked.at(-1)).toMatchObject({ what: "POST /api/chats/c/messages", body: { instead: 5, way: "old" } });
  });
});

describe("a message that had not left when the page was loaded anew", () => {
  /** The history of a tab outlives the page. */
  async function reload(begunIs?: "over" | "elsewhere") {
    let state: unknown = null;
    const hears: Record<string, () => void> = {};
    const addEventListener = (name: string, hear: () => void) => (hears[name] = hear);
    const history = {
      get state() {
        return state;
      },
      replaceState: (next: unknown) => (state = structuredClone(next)),
    };
    vi.stubGlobal("window", { addEventListener, history, location: { pathname: "/" } });
    vi.stubGlobal("document", { addEventListener, documentElement: { lang: "ru" } });
    const { sendMessage, data } = await page();
    mac.isGone = true;
    void sendMessage("c", "Не ушло", ["a"]);
    await pass(0);
    const { key } = data.get().outbox[0]!;
    hears.beforeunload!();
    await pass(0);
    // Nothing of the old page is left but what it has packed.
    vi.clearAllTimers();
    vi.resetModules();
    Object.assign(mac, { isGone: false, begunIs, asked: [] });
    const next = await page();
    await pass(0);
    return { ...next, key };
  }

  it("waits on the Mac under the name it had, and never goes by itself", async () => {
    const { key } = await reload();
    expect(mac.asked[0]).toMatchObject({ what: `PUT /api/begun/${key}`, body: { words: "Не ушло", choice: { kind: "unsent" } } });
    await pass(60_000);
    expect(mac.said).toEqual([]);
  });

  it("is not told as undelivered when it had arrived after all", async () => {
    const { data } = await reload("over");
    expect(data.get().outbox).toEqual([]);
  });

  it("is told once, in the words of the Mac, when the last word of the old page has got through", async () => {
    const { data, key } = await reload("elsewhere");
    expect(data.get().outbox).toEqual([]);
    data.set({ ...data.get(), ready: true, begun: [{ ...left, id: key, words: "Не ушло" }] });
    expect(data.get().outbox).toMatchObject([{ key, status: "failed", kept: true }]);
  });
});

describe("what the Mac has kept", () => {
  it("stands in the chat until somebody sends it or puts it away on any device", async () => {
    const { data } = await page();
    data.set({ ...data.get(), ready: true, begun: [left] });
    expect(data.get().outbox).toMatchObject([
      { key: "k", status: "failed", problem: "Осталось на устройстве iPhone. Уйдёт без файла «смета.pdf»: он не успел дойти." },
    ]);
    data.set({ ...data.get(), begun: [] });
    expect(data.get().outbox).toEqual([]);
  });

  it("says why it was refused, also after a reload and on every other device", async () => {
    const { data } = await page();
    data.set({ ...data.get(), ready: true, begun: [{ ...left, choice: { kind: "unsent", to: ["a"], problem: "На диске нет места" } }] });
    expect(data.get().outbox).toMatchObject([{ key: "k", status: "failed", problem: "На диске нет места" }]);
  });

  it("does not go any more from here when it was put away elsewhere while it waited for the connection", async () => {
    const { sendMessage, data } = await page();
    mac.isGone = true;
    void sendMessage("c", "Передумал", ["a"]);
    await pass(0);
    const [{ key }] = data.get().outbox as [Outgoing];
    // The page of the phone was put away for a moment, so the Mac has it as well.
    data.set({ ...data.get(), ready: true, begun: [{ ...left, id: key }], outbox: data.get().outbox.map((one) => ({ ...one, kept: true })) });
    expect(states(data.get().outbox)).toEqual(["Передумал: away"]);
    mac.isGone = false;
    data.set({ ...data.get(), begun: [] });
    await pass(20_000);
    expect([mac.said, data.get().outbox]).toEqual([[], []]);
  });

  it("does not come back after it was sent or put away here, however late the Mac hears of that", async () => {
    const { sendAgain, discard, data } = await page();
    const other = { ...left, id: "other" };
    data.set({ ...data.get(), ready: true, begun: [left, other] });
    void sendAgain(data.get().outbox[0]!);
    discard("other");
    await pass(0);
    data.set({ ...data.get(), outbox: [], begun: [other, left] });
    expect(data.get().outbox).toEqual([]);
    expect(mac.said).toEqual(["Не ушло"]);
  });
});
