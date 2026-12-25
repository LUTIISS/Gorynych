import type { Locator, Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { png, sizeOf } from "./pictures.ts";
import { expect } from "./setup.ts";

/** A file, as a person or another program would give it. */
export interface Given {
  name: string;
  type: string;
  bytes: Buffer;
}

export const picture = (name: string, width = 80, height = 60): Given => ({
  name,
  type: "image/png",
  bytes: png(width, height),
});
export const paper = (name: string, size = 1200): Given => ({ name, type: "application/pdf", bytes: Buffer.alloc(size, 7) });

/** The files over the words of a message that is being written. */
export const chosen = (page: Page) => page.getByRole("list", { name: word("Приложено", "Attached") }).getByRole("listitem");

/** So many are chosen, and all of them are on the Mac. */
export async function arrived(page: Page, count = 1) {
  await expect(chosen(page)).toHaveCount(count);
  await expect(chosen(page).getByRole("progressbar")).toHaveCount(0);
}

/** The paperclip, and then the panel of the system. */
export async function attach(page: Page, ...files: Given[]) {
  const panel = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: word("Приложить файлы", "Attach files") }).click();
  await (await panel).setFiles(files.map(({ name, type, bytes }) => ({ name, mimeType: type, buffer: bytes })));
}

/** The pictures of a message, each of which can be opened. */
export const picturesIn = (message: Locator) => message.locator("button:has(img)");

/** What another program puts on the clipboard or carries over the page. Made in the page: nobody touches those of this Mac. */
const pack = (files: Given[], words = "") => ({
  words,
  files: files.map(({ name, type, bytes }) => ({ name, type, bytes: bytes.toString("base64") })),
});

/** Command+V in the place that has the focus. False when the page has left it to the browser, which puts in the words. */
export function paste(page: Page, files: Given[], words?: string): Promise<boolean> {
  return page.evaluate(({ words, files }) => {
    const clipboardData = new DataTransfer();
    for (const { name, type, bytes } of files) {
      clipboardData.items.add(new File([Uint8Array.from(atob(bytes), (letter) => letter.charCodeAt(0))], name, { type }));
    }
    if (words) clipboardData.setData("text/plain", words);
    const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event.defaultPrevented;
  }, pack(files, words));
}

/** Something is held over this place, as a browser tells it: again and again. Returns the way to let it go, or to take it away. */
export async function carry(over: Locator, files: Given[]) {
  await over.evaluate((place, { files }) => {
    const dataTransfer = new DataTransfer();
    for (const { name, type, bytes } of files) {
      dataTransfer.items.add(new File([Uint8Array.from(atob(bytes), (letter) => letter.charCodeAt(0))], name, { type }));
    }
    const say = (kind: string) => place.dispatchEvent(new DragEvent(kind, { dataTransfer, bubbles: true, cancelable: true }));
    const timer = setInterval(() => say("dragover"), 50);
    Object.assign(window, {
      leave: () => clearInterval(timer),
      drop() {
        clearInterval(timer);
        say("drop");
      },
    });
  }, pack(files));
  const call = (name: "drop" | "leave") =>
    over.page().evaluate((name) => (window as unknown as Record<string, () => void>)[name]!(), name);
  return { drop: () => call("drop"), leave: () => call("leave") };
}

/** The person has said this some time ago, maybe on another device. Codex works on it, and is done with what was before. */
export function saidWith(core: MockCore, words: string, files: Given[], chatId = "safari") {
  const ids = files.map(({ name, type, bytes }) => core.shelf.keep(name, bytes, type === "image/png" ? sizeOf(bytes) : undefined).id);
  const codex = core.actor(chatId, core.chat(chatId).members.length - 1);
  core.wake([codex.id]);
  if (core.member(codex.id).state !== "idle") codex.finish();
  core.sayTo(chatId, words, [codex.id], ids);
  return ids;
}

/** Loaded and drawn. */
export const isDrawn = (image: Locator) =>
  image.evaluate((one) => (one as HTMLImageElement).complete && (one as HTMLImageElement).naturalWidth > 0);

/**
 * Fingers on a place, from its middle. No engine lets a test put down two real ones, so the page is told of them as it is told
 * of real ones, and only the hold on a finger that is not there is left out.
 */
export async function fingers(on: Locator) {
  const { x, y, width, height } = (await on.boundingBox())!;
  await on.page().evaluate(() => {
    Element.prototype.setPointerCapture = () => {};
  });
  const tell = (kind: string) => (finger: number, dx: number, dy: number) =>
    on.dispatchEvent(kind, {
      pointerId: 100 + finger,
      pointerType: "touch",
      isPrimary: finger === 0,
      button: 0,
      clientX: x + width / 2 + dx,
      clientY: y + height / 2 + dy,
    });
  return { down: tell("pointerdown"), move: tell("pointermove"), up: tell("pointerup") };
}
