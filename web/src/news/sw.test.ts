import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const HOME = "https://hq.example.com";
const pathOf = (request: string | { url: string }) => new URL(typeof request === "string" ? request : request.url, HOME).pathname;

interface Page {
  url: string;
  visibilityState: string;
  postMessage: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
}

/** The file as a browser would run it, with a browser that only pretends. Nothing is shown and nothing is fetched. */
function start(language = "ru-RU") {
  const listeners = new Map<string, (event: unknown) => void>();
  const stores = new Map<string, Map<string, Response>>();
  /** A phone without room takes nothing more. */
  const disk = { isFull: false };
  /** What the Mac serves. Missing is a Mac that does not answer. */
  const files = new Map<string, string>();
  const fetch = vi.fn(async (request: string | { url: string }) => {
    const text = files.get(pathOf(request));
    if (text === undefined) throw new TypeError("Load failed");
    return new Response(text);
  });
  const cacheOf = (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    const cache = {
      match: async (request: string | { url: string }) => store.get(pathOf(request))?.clone(),
      put: async (request: string | { url: string }, answer: Response) => {
        if (disk.isFull) throw new DOMException("no room", "QuotaExceededError");
        store.set(pathOf(request), answer);
      },
      addAll: async (names: string[]) => {
        if (disk.isFull) throw new DOMException("no room", "QuotaExceededError");
        const answers = await Promise.all(names.map((name) => fetch(name)));
        names.forEach((name, place) => store.set(name, answers[place]!));
      },
      keys: async () => [...store.keys()].map((path) => ({ url: HOME + path })),
      delete: async (request: string) => store.delete(pathOf(request)),
    };
    return cache;
  };
  const caches = {
    open: async (name: string) => cacheOf(name),
    match: (request: string | { url: string }, { cacheName }: { cacheName: string }) => cacheOf(cacheName).match(request),
  };
  const pages: Page[] = [];
  const self = {
    addEventListener: (kind: string, listener: (event: unknown) => void) => listeners.set(kind, listener),
    location: { origin: HOME },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(), matchAll: async () => pages, openWindow: vi.fn() },
    registration: { showNotification: vi.fn(async (_title: string, _options: Record<string, unknown>) => {}) },
    navigator: { language, setAppBadge: vi.fn(async (_count: number) => {}) },
  };
  new Function("self", "caches", "fetch", source)(self, caches, fetch);

  /** How long the page has waited for its last answer. */
  const last = { took: 0 };
  /** Everything the browser would wait for before it ends the worker. */
  const send = async (kind: string, event: object = {}) => {
    const waits: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    listeners.get(kind)!({
      ...event,
      waitUntil: (work: Promise<unknown>) => waits.push(work),
      respondWith: (response: Promise<Response>) => {
        const began = Date.now();
        answer = response.finally(() => (last.took = Date.now() - began));
      },
    });
    const said = await answer;
    await Promise.all(waits);
    return said;
  };
  const get = (path: string, mode = "cors", method = "GET") => send("fetch", { request: { url: HOME + path, mode, method } });
  const kept = () => [...(stores.get("gorynych-page")?.keys() ?? [])].toSorted();
  const push = (said: unknown) => send("push", { data: { json: () => JSON.parse(said as string) } });
  const shown = () => self.registration.showNotification.mock.calls;
  return { self, files, fetch, pages, stores, disk, send, get, kept, push, shown, last };
}

const page = (url: string, visibilityState = "hidden"): Page => ({ url: HOME + url, visibilityState, postMessage: vi.fn(), focus: vi.fn() });

/** With a script of its own inside, as the real one has. What that one names is not a file of the page. */
const version = (n: number) =>
  `<script>register("/sw.js")</script><script src="/assets/index-${n}.js"></script><link href="/assets/index-${n}.css">`;
function serve(files: Map<string, string>, n: number) {
  files.clear();
  files.set("/", version(n));
  files.set("/chat/c1", version(n));
  files.set(`/assets/index-${n}.js`, `code ${n}`);
  files.set(`/assets/index-${n}.css`, `styles ${n}`);
}

describe("a push", () => {
  const notice = { title: "Порядок лимитов", body: "Codex просит разрешения\npnpm add sharp", tag: "ask:7", data: { chat: "c1" } };
  const news = { web_push: 8030, app_badge: 3, notification: { ...notice, navigate: `${HOME}/chat/c1` } };

  it("is shown with its words, and the number stands on the icon", async () => {
    const { push, shown, self } = start();
    await push(JSON.stringify(news));
    expect(shown()).toEqual([
      ["Порядок лимитов", expect.objectContaining({ body: notice.body, tag: "ask:7", renotify: true, silent: false, icon: "/icons/icon-192.png", data: { chat: "c1" } })],
    ]);
    expect(self.navigator.setAppBadge).toHaveBeenCalledWith(3);
  });

  it("says more in the place of the one before without a sound", async () => {
    const { push, shown } = start();
    await push(JSON.stringify({ ...news, notification: { ...news.notification, silent: true } }));
    expect(shown()).toEqual([["Порядок лимитов", expect.objectContaining({ tag: "ask:7", renotify: false, silent: true })]]);
  });

  it("is never swallowed, or iOS would take the permission away: also one that cannot be read is shown", async () => {
    for (const said of ["", "{", "{}"]) {
      const { push, shown } = start();
      await push(said);
      expect(shown()).toEqual([["Горыныч", expect.objectContaining({ body: "Есть новое", renotify: false })]]);
    }
  });

  it("speaks the language of the Mac, and without a word from it that of the page that is kept", async () => {
    const last = ({ shown }: ReturnType<typeof start>) => {
      const [title, { body, lang }] = shown().at(-1)!;
      return [title, body, lang];
    };
    const one = start();
    await one.push(JSON.stringify({ notification: { title: "Order of limits", body: "Codex is asking", lang: "en" } }));
    expect(last(one)).toEqual(["Order of limits", "Codex is asking", "en"]);
    one.files.set("/", '<!doctype html><html data-theme="dark" lang="en"><title>Gorynych</title>');
    await one.send("install");
    await one.push("");
    expect(last(one)).toEqual(["Gorynych", "Something is new", "en"]);
    // Before a page is kept it is the language of the device, and English where the app does not have that one.
    for (const [language, words] of [["ru-RU", "Есть новое"], ["en-GB", "Something is new"], ["de-DE", "Something is new"]] as const) {
      const fresh = start(language);
      await fresh.push("{");
      expect(last(fresh)[1]).toBe(words);
    }
  });

  it("is left to the system when the system has understood it by itself", async () => {
    const { send, shown } = start();
    await send("push", { notification: {}, data: { json: () => news } });
    expect(shown()).toEqual([]);
  });
});

describe("a touch on a notice", () => {
  const touch = (one: ReturnType<typeof start>, chat?: string) => {
    const notification = { data: { chat }, close: vi.fn() };
    return one.send("notificationclick", { notification }).then(() => notification);
  };
  const wish = async ({ stores }: ReturnType<typeof start>) => (await stores.get("gorynych-wish")!.get("/wish")!.clone().json()).path;

  it("tells the open page where to go and brings it to the front, so that nothing typed there is lost", async () => {
    const one = start();
    const [window, behind, inFront] = [page("/w/c9", "visible"), page("/settings"), page("/chat/c2", "visible")];
    one.pages.push(window, behind, inFront);
    const notification = await touch(one, "c1");
    expect(await wish(one)).toBe("/chat/c1");
    expect(inFront.postMessage).toHaveBeenCalledWith("wish");
    expect(inFront.focus).toHaveBeenCalled();
    expect(window.postMessage).not.toHaveBeenCalled();
    expect(behind.focus).not.toHaveBeenCalled();
    expect(one.self.clients.openWindow).not.toHaveBeenCalled();
    expect(notification.close).toHaveBeenCalled();
  });

  it("leads to the devices when it was about the door, and nowhere but on this page", async () => {
    for (const [there, wanted] of [["/settings/devices", "/settings/devices"], ["https://example.com", "/"], [undefined, "/"]]) {
      const one = start();
      const notification = { data: { chat: "", page: there }, close: vi.fn() };
      await one.send("notificationclick", { notification });
      expect(one.self.clients.openWindow).toHaveBeenCalledWith(wanted);
    }
  });

  it("opens a new page when there is none, and writes the way down, because iOS may lose it", async () => {
    const one = start();
    await touch(one, "a/b");
    expect(one.self.clients.openWindow).toHaveBeenCalledWith("/chat/a%2Fb");
    expect(await wish(one)).toBe("/chat/a%2Fb");
  });

  it("leads there also on a phone that has no room to write anything down", async () => {
    const one = start();
    one.disk.isFull = true;
    await touch(one, "c1");
    expect(one.self.clients.openWindow).toHaveBeenCalledWith("/chat/c1");
  });

  it("leads to the first page when it does not say where", async () => {
    const one = start();
    await touch(one);
    expect(one.self.clients.openWindow).toHaveBeenCalledWith("/");
  });
});

describe("the page itself", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** What is kept is only kept when the page has been at rest for a second. */
  const settle = async <T>(work: Promise<T>, ms = 0) => {
    await vi.advanceTimersByTimeAsync(ms + 1000);
    return work;
  };

  it("is kept from the first visit on, with everything it is built of", async () => {
    const { files, send, kept, self } = start();
    serve(files, 1);
    await settle(send("install"));
    expect(kept()).toEqual(["/", "/assets/index-1.css", "/assets/index-1.js"]);
    expect(self.skipWaiting).toHaveBeenCalled();
  });

  it("does not stand in the way of news when it could not be kept", async () => {
    const { send, self } = start();
    await settle(send("install"));
    expect(self.skipWaiting).toHaveBeenCalled();
  });

  it("is a new one at the next opening, and nothing is left of the old one but the fonts", async () => {
    const { files, send, get, kept } = start();
    serve(files, 1);
    files.set("/assets/geist-1.woff2", "font");
    await settle(send("install"));
    await settle(get("/assets/geist-1.woff2"));
    serve(files, 2);
    const answer = await settle(get("/chat/c1", "navigate"));
    expect(await answer!.text()).toBe(version(2));
    expect(kept()).toEqual(["/", "/assets/geist-1.woff2", "/assets/index-2.css", "/assets/index-2.js"]);
  });

  it("comes first after an update, and what is only kept for later comes when it has all that it needs", async () => {
    const { files, send, get, kept, fetch } = start();
    serve(files, 1);
    await settle(send("install"));
    serve(files, 2);
    files.set("/", `${version(2)}<link href="/assets/chat-2.js"><link href="/assets/rare-2.js">`);
    files.set("/assets/chat-2.js", "the chat").set("/assets/rare-2.js", "what hardly anybody opens");
    const real = fetch.getMockImplementation()!;
    fetch.mockClear();
    fetch.mockImplementation(async (request) => {
      if (pathOf(request).endsWith(".js")) await new Promise((resolve) => setTimeout(resolve, 3000));
      return real(request);
    });
    const asked = () => fetch.mock.calls.map(([request]) => pathOf(request));

    const opening = [get("/", "navigate")];
    await vi.advanceTimersByTimeAsync(50);
    opening.push(get("/assets/index-2.js"), get("/assets/index-2.css"));
    await vi.advanceTimersByTimeAsync(3500);
    opening.push(get("/assets/chat-2.js"));
    await vi.advanceTimersByTimeAsync(3500);
    expect(asked()).toEqual(["/", "/assets/index-2.js", "/assets/index-2.css", "/assets/chat-2.js"]);
    await settle(Promise.all(opening), 3500);
    expect(asked().slice(4)).toEqual(["/assets/rare-2.js"]);
    expect(kept()).toEqual(["/", "/assets/chat-2.js", "/assets/index-2.css", "/assets/index-2.js", "/assets/rare-2.js"]);
  });

  it("stays as it was when a file of the new version did not come: half a page is worse than an old one", async () => {
    const { files, send, get, kept } = start();
    serve(files, 1);
    await settle(send("install"));
    serve(files, 2);
    files.delete("/assets/index-2.css");
    await settle(get("/", "navigate"));
    expect(kept()).toEqual(["/", "/assets/index-1.css", "/assets/index-1.js"]);
  });

  it("gives way to the words of a Mac that does not let this browser in", async () => {
    const { send, get, files, fetch } = start();
    files.set("/", "<main>Gorynych</main>");
    await send("install");
    fetch.mockResolvedValue(new Response("<h1>Another account</h1>", { status: 403 }));
    const said = await settle(get("/chat/a", "navigate"));
    expect([said!.status, await said!.text()]).toEqual([403, "<h1>Another account</h1>"]);
  });

  it("opens at any address while the Mac sleeps", async () => {
    const { files, send, get } = start();
    serve(files, 1);
    await settle(send("install"));
    files.clear();
    expect(await (await settle(get("/chat/c1", "navigate")))!.text()).toBe(version(1));
    expect(await (await settle(get("/assets/index-1.js")))!.text()).toBe("code 1");
  });

  it("does not wait longer than two seconds, and what comes later is there the next time", async () => {
    const { files, send, get, fetch, stores, last } = start();
    serve(files, 1);
    await settle(send("install"));
    serve(files, 2);
    const slowly = (ms: number) => {
      const real = fetch.getMockImplementation()!;
      fetch.mockImplementationOnce(async (request) => {
        await new Promise((resolve) => setTimeout(resolve, ms));
        return real(request);
      });
    };
    slowly(1500);
    expect(await (await settle(get("/", "navigate"), 1500))!.text()).toBe(version(2));
    serve(files, 3);
    slowly(9000);
    expect(await (await settle(get("/", "navigate"), 9000))!.text()).toBe(version(2));
    expect(last.took).toBe(2000);
    expect(await stores.get("gorynych-page")!.get("/")!.clone().text()).toBe(version(3));
  });

  it("opens on a phone that has no room for a copy: every file comes from the Mac", async () => {
    const { files, send, get, kept, disk } = start();
    disk.isFull = true;
    serve(files, 1);
    await settle(send("install"));
    expect(await (await settle(get("/", "navigate")))!.text()).toBe(version(1));
    expect(await (await settle(get("/assets/index-1.js")))!.text()).toBe("code 1");
    expect(kept()).toEqual([]);
  });

  it("asks the Mac for nothing that has not changed", async () => {
    const { files, send, get, fetch } = start();
    serve(files, 1);
    await settle(send("install"));
    fetch.mockClear();
    await settle(get("/assets/index-1.js"));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("is not what the plain one is kept as, which is there for when it does not open", async () => {
    const { send, get, files, fetch, kept } = start();
    serve(files, 1);
    await send("install");
    const before = kept();
    fetch.mockClear();
    for (const path of ["/state", "/state/chat/c1"]) expect(await get(path, "navigate"), "the browser asks the Mac itself").toBeUndefined();
    expect(await get("/state/own.js")).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    expect(kept()).toEqual(before);
  });

  it("is all that is kept: answers of the Mac and changes go past it", async () => {
    const { get, fetch, kept } = start();
    expect(await get("/api/state")).toBeUndefined();
    expect(await get("/api/chats/c1/events?limit=100")).toBeUndefined();
    expect(await get("/", "navigate", "POST")).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    expect(kept()).toEqual([]);
  });
});
