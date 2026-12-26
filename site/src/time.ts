/**
 * Scrolling is the time inside the window. One number says how far it has got: from an even number to the next one the words
 * of a scene rest, from an odd one to the next even one they leave and those of the next scene come.
 *
 *     0 .. 1  the first scene rests      1 .. 2  the second one comes      2 .. 3  the second one rests      and so on
 */

export const clamp = (value: number, low = 0, high = 1) => (value < low ? low : value > high ? high : value);
export const mix = (one: number, other: number, share: number) => one + (other - one) * share;

/** Begins and ends without a jerk. */
export const soft = (share: number) => share * share * (3 - 2 * share);

/** How much of a stretch of time is over. */
export const cue = (time: number, from: number, to: number) => soft(clamp((time - from) / (to - from)));

/** Values at moments, and everything between them. */
export function track(time: number, ...keys: [moment: number, value: number][]): number {
  let [before, value] = keys[0]!;
  for (const [moment, next] of keys) {
    if (time <= moment) return moment === before ? next : mix(value, next, soft(clamp((time - before) / (moment - before))));
    [before, value] = [moment, next];
  }
  return value;
}

interface Rest {
  from: number;
  to: number;
  /** There are rooms between it and the scene before it. */
  isApart: boolean;
}

export class Clock {
  private rests: Rest[] = [];

  /** Asks the page where the words come to rest. They stick, so the browser moves them and not this script. */
  measure(scenes: HTMLElement[]) {
    this.rests = scenes.map((scene, place) => {
      const words = scene.querySelector<HTMLElement>(".words")!;
      const top = scene.offsetTop;
      const isApart = place > 0 && !scene.previousElementSibling?.matches(".scene, .stage");
      if (place === scenes.length - 1) return { from: top, to: top, isApart };
      const { position, top: stop } = getComputedStyle(words);
      const rest = Number.parseFloat(stop);
      const from = place === 0 ? 0 : top + Number.parseFloat(getComputedStyle(scene).paddingTop) - rest;
      if (position !== "sticky") return { from, to: from + 1, isApart };
      const room = Number.parseFloat(getComputedStyle(scene).paddingBottom);
      return { from, to: Math.max(from + 1, top + scene.offsetHeight - room - words.offsetHeight - rest), isApart };
    });
  }

  at(scroll: number): number {
    const { rests } = this;
    for (const [place, { from, to, isApart }] of rests.entries()) {
      if (scroll < from) {
        const before = rests[place - 1]?.to ?? 0;
        const share = clamp((scroll - before) / (from - before));
        // Somewhere among the rooms, where nobody sees it, it is the next scene at once.
        return 2 * place - 1 + (isApart ? Math.round(share) : share);
      }
      if (scroll <= to) return 2 * place + (to > from ? (scroll - from) / (to - from) : 0);
    }
    return 2 * (rests.length - 1);
  }

  /** How far the page has gone on since the film was over. */
  since(scroll: number): number {
    return Math.max(0, scroll - this.rests.at(-2)!.to);
  }

  /** The place on the page where a moment is. */
  scrollTo(time: number): number {
    const place = Math.floor(time / 2);
    const share = time - Math.floor(time);
    const { from, to } = this.rests[place]!;
    if (Math.floor(time) % 2 === 0) return mix(from, to, share);
    return mix(to, this.rests[place + 1]!.from, share);
  }
}
