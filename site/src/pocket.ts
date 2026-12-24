import { dress, fade, find } from "./dress.ts";
import { type Box, faceWidth, type Layout, PHONE_HEIGHT } from "./layout.ts";
import { during, since } from "./moments.ts";
import type { Screen } from "./screen.ts";
import type { Talk } from "./talk.ts";

/** The head of a chat on a phone, and a line of air at the lower edge. */
const HEAD = 52;
const AIR = 14;
/** The bar with the clock at the top, and the one for the thumb at the bottom. */
const [CLOCK, THUMB] = [54, 30];
/** The field for the message, which goes where a phone on its side has no room for it. */
const FIELD = 112;

/**
 * The scenes on the phone: a notice on the locked screen, «Это ты?», and the yes in the chat. On a phone it is the chat of
 * the first scenes that gets there, otherwise a chat of its own.
 */
export class Pocket {
  /** Something has come in, or has been allowed. */
  onNews: () => void = () => {};
  private readonly talk: Talk;
  private readonly face: Screen;
  private readonly lock: HTMLElement;
  private readonly island: HTMLElement;
  private wasCalled = false;
  private wasAllowed = false;

  constructor(stage: HTMLElement, talk: Talk, face: string) {
    this.talk = talk;
    this.face = talk.screen.beside(face);
    this.lock = find(stage, ".lock");
    this.island = find(stage, ".island");
  }

  fit() {
    this.talk.screen.size(PHONE_HEIGHT, CLOCK, THUMB);
    this.talk.measure();
  }

  paint(time: number, now: number, layout: Layout, frame: Box) {
    const isWide = layout.face === "wide";
    const scale = isWide ? layout.phone.scale : frame.w / faceWidth.phone;
    // While the window is wider than a phone, the phone stands in the middle of it.
    const x = isWide ? (layout.phone.w - frame.w) / 2 / scale : 0;
    const goes = 1 - during(time, "pocketGoes");
    /** How much of the phone is not below the edge of the browser. */
    const seen = Math.min(layout.phone.h, layout.height - layout.phone.y) / scale;

    this.paintLock(time, isWide ? goes : 1 - during(time, "limitsGo"));

    const { screen } = this.talk;
    const isCovered = time > since.covered;
    screen.show(isCovered ? goes : isWide ? 0 : 1 - during(time, "chatGoes"));
    this.paintFace(time, scale, x, seen);
    if (isWide && !isCovered) return;

    screen.place(scale, x);
    if (isCovered) {
      // Behind the locked screen the app gets the whole phone. Its field may lie below the edge of the browser then.
      if (!isWide) screen.size(PHONE_HEIGHT, CLOCK, THUMB);
      this.talk.at(time, now, Math.min(this.talk.view, seen - CLOCK - HEAD - AIR));
    } else {
      const height = Math.min(frame.h, layout.height - frame.y) / scale;
      const isLow = height < 420;
      screen.size(Math.round(height + (isLow ? FIELD * during(time, "alone") : 0)), 0, 0);
      this.talk.at(time, now, Math.min(this.talk.view, height - HEAD - AIR));
    }

    const isAllowed = time > since.allowed;
    this.talk.allow(time > since.pressed, isAllowed);
    if (isAllowed && !this.wasAllowed) this.onNews();
    this.wasAllowed = isAllowed;
  }

  /** The locked screen lies over everything, and goes up when the notice is pressed. */
  private paintLock(time: number, goes: number) {
    const comes = during(time, "locks");
    const up = during(time, "unlocks");
    fade(this.lock, up < 1 ? comes : 0);
    dress(this.lock, "transform", `translateY(${(-up * 100).toFixed(2)}%)`);
    const isCalled = time > since.called;
    this.lock.classList.toggle("called", isCalled);
    if (isCalled && !this.wasCalled) this.onNews();
    this.wasCalled = isCalled;

    fade(this.island, comes * goes);
    this.island.classList.toggle("open", time > since.opened);
  }

  private paintFace(time: number, scale: number, x: number, seen: number) {
    const { face } = this;
    face.show(time > since.covered && time < 7 ? 1 : 0);
    // Who it is, is clear at once: the question fades away by itself and not with the page.
    face.host.classList.toggle("known", time > since.known);
    face.host.classList.toggle("pressed", time > since.faceShown);
    const isWhole = seen >= PHONE_HEIGHT - 1;
    face.size(Math.min(PHONE_HEIGHT, seen), CLOCK, isWhole ? THUMB : AIR);
    face.place(scale, x);
  }
}
