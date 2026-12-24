import type { Page } from "@playwright/test";
import { word } from "../mock/language.ts";
import { expect } from "./setup.ts";

interface WithTracks {
  tracks: MediaStreamTrack[];
}

/**
 * Chrome has a pretend microphone (tests/mock/microphone.ts). WebKit has none, so there the way to the microphone is
 * replaced before the page begins, and the real one is never asked for. Both keep what they have given out.
 */
export async function pretend(page: Page) {
  const isWebKit = page.context().browser()!.browserType().name() === "webkit";
  await page.addInitScript((isWebKit) => {
    const seen = window as unknown as WithTracks;
    seen.tracks = [];
    // On the prototype: WebKit may forget what is put on the object itself.
    const real = MediaDevices.prototype.getUserMedia;
    const tone = async () => {
      const context = new AudioContext();
      await context.resume();
      const voice = new OscillatorNode(context, { frequency: 200 });
      const volume = new GainNode(context, { gain: 0.2 });
      const out = context.createMediaStreamDestination();
      voice.connect(volume).connect(out);
      voice.start();
      return out.stream;
    };
    MediaDevices.prototype.getUserMedia = async function (asked) {
      const stream = isWebKit ? await tone() : await real.call(this, asked);
      seen.tracks.push(...stream.getTracks());
      return stream;
    };
  }, isWebKit);
}

/** The microphone does not answer, and this is why. */
export const refuseMicrophone = (page: Page, name: string) =>
  page.addInitScript((why) => {
    MediaDevices.prototype.getUserMedia = async () => {
      throw new DOMException("", why);
    };
  }, name);

/** Whether each microphone that was given to the page is still on. */
export const microphones = (page: Page) =>
  page.evaluate(() => (window as unknown as WithTracks).tracks.map(({ readyState }) => readyState));

export const microphone = (page: Page) => page.getByRole("button", { name: word("Надиктовать", "Dictate") });
export const finishButton = (page: Page) => page.getByRole("button", { name: word("Готово", "Done"), exact: true });
export const level = (page: Page) => page.locator("[data-level]");

/** Presses the button and speaks for a second. The first microphone of a browser may take its time to begin. */
export async function speak(page: Page) {
  await microphone(page).click();
  await isHeard(page);
}

/** A second of sound has come. */
export const isHeard = (page: Page) => expect(page.getByRole("timer")).toHaveText(/^0:0[1-9]$/, { timeout: 15_000 });
