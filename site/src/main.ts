import { find } from "./dress.ts";
import { Film, type Pack } from "./film.ts";
import { apply, type Face, type Layout, layoutOf } from "./layout.ts";
import { Questions } from "./questions.ts";
import type { Bar } from "./talk.ts";
import { clamp, Clock } from "./time.ts";

declare global {
  /** Called by the files with the later scenes. */
  var scenes: (face: Face, pack: Pack) => void;
}

const page = document.documentElement;
/** Where this file lies, and the later scenes beside it. The page of another language is a folder further down. */
const { src: home } = document.currentScript as HTMLScriptElement;

/** Without the film the page shows its words and pictures. */
const giveUp = () => page.classList.remove("live");

/** The height of the browser while its bars are shown. On a phone they come and go, and nothing may jump then. */
function sizeOf(): Layout {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;height:100svh;visibility:hidden";
  document.body.append(probe);
  const height = probe.offsetHeight || innerHeight;
  probe.remove();
  return layoutOf(page.clientWidth, height);
}

function start() {
  let layout = sizeOf();
  apply(layout);
  const stage = find(document, ".stage");
  const scenes = [...document.querySelectorAll<HTMLElement>(".scene")];
  const clock = new Clock();
  const film = new Film(stage, layout);
  const { talk, dragon } = film;

  /** How far the film has got. It follows the page with a tiny delay, which takes the steps out of a mouse wheel. */
  let shown = scrollY;
  let opened = 0;
  let before = 0;
  let isAsked = false;

  const paint = (now: number) => {
    isAsked = false;
    if (!page.classList.contains("live")) return;
    // A page in a tab behind others is not painted. It begins when somebody looks at it.
    if (opened === 0) {
      opened = before = now;
      talk.open(now, () => questions.look());
    }
    const passed = Math.min(64, now - before);
    before = now;
    // Who jumps to the end does not see everything in between fly by.
    const most = layout.height * 0.6;
    shown = clamp(shown, scrollY - most, scrollY + most);
    shown += (scrollY - shown) * (1 - Math.exp(-passed / 58));
    if (Math.abs(scrollY - shown) < 0.4) shown = scrollY;

    const time = clock.at(shown);
    film.paint(time, now, now - opened);
    questions.reach(time < 1.25);
    if (shown !== scrollY || talk.isWriting || talk.isMoving || !dragon.isStill) wake();
  };
  const wake = () => {
    if (isAsked) return;
    isAsked = true;
    requestAnimationFrame(paint);
  };
  const measure = () => {
    clock.measure(scenes);
    film.fit(layout);
    wake();
  };

  const questions = new Questions(talk, (round, onOver) => {
    talk.ask(round, clock.at(scrollY), performance.now(), onOver);
    wake();
  });

  // Now and then one of the three blinks.
  const blink = () => {
    if (!document.hidden) {
      dragon.blink(Math.floor(Math.random() * 3) as Bar, performance.now());
      wake();
    }
    setTimeout(blink, 3000 + Math.random() * 5000);
  };
  setTimeout(blink, 7000);
  // They look up when somebody is about to take them along, or touches them on the sheet of the mark.
  const lookUp = () => {
    for (const bar of [0, 1, 2] as const) {
      setTimeout(() => {
        dragon.look(bar, performance.now());
        wake();
      }, bar * 110);
    }
  };
  const touched = [find(stage, ".window"), ...document.querySelectorAll(".get")];
  for (const one of touched) one.addEventListener("pointerenter", lookUp);

  addEventListener("scroll", wake, { passive: true });
  measure();
  void document.fonts.ready.then(measure);
  new ResizeObserver(() => {
    const next = sizeOf();
    if (next.width === layout.width && next.height === layout.height) return;
    // The other interface is another page.
    if (next.face !== layout.face) return location.reload();
    layout = next;
    apply(layout);
    measure();
  }).observe(page);

  globalThis.scenes = (face, pack) => {
    film.add(face, pack);
    if (face === layout.face) questions.add(pack.more);
    measure();
  };
  for (const face of layout.face === "wide" ? ["wide", "phone"] : ["phone"]) {
    const script = document.createElement("script");
    script.src = new URL(`${face}.js`, home).href;
    script.onerror = giveUp;
    document.body.append(script);
  }
}

if (page.classList.contains("live")) {
  try {
    start();
  } catch (error) {
    giveUp();
    throw error;
  }
}
// Who asks for less motion, or no longer does, gets the other page.
matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => location.reload());
