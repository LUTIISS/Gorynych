import { afterEach, describe, expect, it, vi } from "vitest";
import { copyBoth, copyWhenKnown } from "./clipboard";

/** A browser with a clipboard that takes promises. */
function browser(write: (items: { kinds: Record<string, Promise<Blob>> }[]) => Promise<void>) {
  const writeText = vi.fn(async (_words: string) => {});
  vi.stubGlobal("ClipboardItem", class {
    readonly kinds: Record<string, Promise<Blob>>;
    constructor(kinds: Record<string, Promise<Blob>>) {
      this.kinds = kinds;
    }
  });
  vi.stubGlobal("navigator", { clipboard: { write, writeText } });
  return writeText;
}

afterEach(() => vi.unstubAllGlobals());

describe("words that have to be asked for before they are copied", () => {
  it("are promised to the clipboard within the press, because Safari does not listen any more when they come", async () => {
    const taken: string[] = [];
    let isAsked = false;
    const writeText = browser(async ([item]) => {
      isAsked = true;
      taken.push(await (await item!.kinds["text/plain"]!).text());
    });
    let tell = (_words: string) => {};
    const copied = copyWhenKnown(new Promise((resolve) => (tell = resolve)));
    expect(isAsked).toBe(true);
    tell("claude --resume a");
    expect(await copied).toBe(true);
    expect(taken).toEqual(["claude --resume a"]);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("are written in the plain way when the browser wants the words themselves", async () => {
    const writeText = browser(() => Promise.reject(new Error("only words")));
    expect(await copyWhenKnown(Promise.resolve("codex resume b"))).toBe(true);
    expect(writeText).toHaveBeenCalledWith("codex resume b");
  });

  it("say why they have not come, and nothing is copied then", async () => {
    const writeText = browser(async ([item]) => void (await item!.kinds["text/plain"]));
    await expect(copyWhenKnown(Promise.reject(new Error("no answer")))).rejects.toThrow("no answer");
    expect(writeText).not.toHaveBeenCalled();
  });
});

describe("words with a formatted twin", () => {
  const BOTH = { text: "**да**", html: "<p><strong>да</strong></p>" };

  it("lie on the clipboard both ways, so that whoever takes them can choose", async () => {
    const taken: Record<string, string> = {};
    const writeText = browser(async ([item]) => {
      for (const [kind, blob] of Object.entries(item!.kinds)) taken[kind] = await (await blob).text();
    });
    expect(await copyBoth(BOTH)).toBe(true);
    expect(taken).toEqual({ "text/plain": BOTH.text, "text/html": BOTH.html });
    expect(writeText).not.toHaveBeenCalled();
  });

  /** A page that was opened by a local address has only the old way. */
  function oldBrowser(works: boolean) {
    const taken: Record<string, string> = {};
    const listeners = new Set<(event: unknown) => void>();
    const field = { remove() {}, select() {}, setSelectionRange() {} };
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("HTMLElement", class {});
    vi.stubGlobal("document", {
      activeElement: null,
      body: { append() {} },
      createElement: () => field,
      addEventListener: (_kind: string, listener: (event: unknown) => void) => listeners.add(listener),
      removeEventListener: (_kind: string, listener: (event: unknown) => void) => listeners.delete(listener),
      execCommand() {
        const clipboardData = { setData: (kind: string, words: string) => void (taken[kind] = words) };
        if (works) for (const listener of listeners) listener({ clipboardData, preventDefault() {} });
        return works;
      },
    });
    return { taken, listeners };
  }

  it("get there in the old way too, and nothing is left that would change what is copied next", async () => {
    const { taken, listeners } = oldBrowser(true);
    expect(await copyBoth(BOTH)).toBe(true);
    expect(taken).toEqual({ "text/plain": BOTH.text, "text/html": BOTH.html });
    expect(listeners.size).toBe(0);
  });

  it("are not said to be copied when they are not", async () => {
    oldBrowser(false);
    expect(await copyBoth(BOTH)).toBe(false);
  });
});
