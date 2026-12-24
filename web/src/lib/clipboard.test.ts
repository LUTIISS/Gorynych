import { afterEach, describe, expect, it, vi } from "vitest";
import { copyWhenKnown } from "./clipboard";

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
