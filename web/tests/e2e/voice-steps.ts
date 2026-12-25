import type { Page } from "@playwright/test";
import { word } from "../mock/language.ts";
import { type Desk, type Hushed, type Unplugged, unplug } from "../mock/unplugged.ts";
import { expect } from "./setup.ts";

interface Seen {
  tracks: MediaStreamTrack[];
  asked: (MediaStreamConstraints | undefined)[];
}

/**
 * Somebody may be sitting between the microphone and the speakers of this very machine. WebKit plays every sound context through
 * them, also a silent one, and Chrome makes the real microphone ready even when it has a pretend one. So both browsers get a
 * microphone and a context without a machine (tests/mock/unplugged.ts). At GitHub nobody sits there, and Chrome goes its whole
 * way, from the pretend microphone in tests/mock/microphone.ts on. Whatever the page has asked for and got is kept.
 */
export async function pretend(page: Page, special?: Unplugged) {
  const isWebKit = page.context().browser()!.browserType().name() === "webkit";
  if (isWebKit || special || !process.env.CI) await page.addInitScript(unplug, special ?? {});
  else await page.addInitScript(() => (window.AudioContext = (window as unknown as { hushed: Hushed }).hushed.RealContext));
  await page.addInitScript(() => {
    const seen = window as unknown as Seen;
    seen.tracks = [];
    seen.asked = [];
    // On the prototype: WebKit may forget what is put on the object itself.
    const { getUserMedia } = MediaDevices.prototype;
    MediaDevices.prototype.getUserMedia = async function (asked) {
      seen.asked.push(asked);
      const stream = await getUserMedia.call(this, asked);
      seen.tracks.push(...stream.getTracks());
      return stream;
    };
  });
}

/** With this in its address the last piece of what was said comes to the Mac, and asks for the whole text. */
export const LAST_PIECE = "last=true";

/** The microphone does not answer, and this is why. */
export const refuseMicrophone = (page: Page, name: string) =>
  page.addInitScript((why) => {
    MediaDevices.prototype.getUserMedia = async () => {
      throw new DOMException("", why);
    };
  }, name);

/** Whether each microphone that was given to the page is still on. */
export const microphones = (page: Page) =>
  page.evaluate(() => (window as unknown as Seen).tracks.map(({ readyState }) => readyState));

/** The name of the one that listens. */
export const listening = (page: Page) =>
  page.evaluate(() => {
    const live = (window as unknown as Seen).tracks.filter(({ readyState }) => readyState === "live");
    return live.map(({ label }) => label).join(" and ");
  });

/** What the page has asked the browser for, each time. */
export const asked = (page: Page) => page.evaluate(() => (window as unknown as Seen).asked);

/** Only for microphones that do something special. */
export const setVolume = (page: Page, name: string, volume: number) =>
  page.evaluate(([name, volume]) => (window as unknown as { desk: Desk }).desk.setVolume(name, volume), [name, volume] as const);
export const plugIn = (page: Page, names: string[]) =>
  page.evaluate((names) => (window as unknown as { desk: Desk }).desk.setNames(names), names);
export const breakDown = (page: Page, name: string) =>
  page.evaluate((name) => (window as unknown as { desk: Desk }).desk.breakDown(name), name);

/** The last microphone goes by itself: pulled out, or taken by a call. */
export const pullOut = (page: Page) =>
  page.evaluate(() => {
    const track = (window as unknown as Seen).tracks.at(-1)!;
    track.stop();
    track.dispatchEvent(new Event("ended"));
  });

export const microphone = (page: Page) => page.getByRole("button", { name: word("Надиктовать", "Dictate") });
export const finishButton = (page: Page) => page.getByRole("button", { name: word("Готово", "Done"), exact: true });
export const level = (page: Page) => page.locator("[data-level]");

/** Presses the button and speaks for a second. The first microphone of a browser may take its time to begin. */
export async function speak(page: Page) {
  await microphone(page).click();
  await isHeard(page);
}

/** Which microphone listens, in the bar. A press shows the others. */
export const chooser = (page: Page) => page.getByRole("button", { name: word(/^Микрофон: /, /^Microphone: /) });

/** Nothing at all comes from the microphone, and that has been said. */
export async function speakIntoNothing(page: Page) {
  await pretend(page, { names: ["Razer Seiren V2 Pro", "MacBook Pro Microphone"], volume: 0 });
  await page.reload();
  await microphone(page).click();
  await expect(page.getByText(word("молчит. Проверь", "is silent. Check"))).toBeVisible();
}

/** A second of sound has come. */
export const isHeard = (page: Page) => expect(page.getByRole("timer")).toHaveText(/^0:0[1-9]$/, { timeout: 15_000 });
