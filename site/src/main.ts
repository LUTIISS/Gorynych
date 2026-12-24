import { find } from "./dress.ts";
import { Film, type Pack } from "./film.ts";
import { apply, type Face, type Layout, layoutOf } from "./layout.ts";
import type { Three } from "./lines.ts";
import { Questions } from "./questions.ts";
import { clamp, Clock } from "./time.ts";

declare global {
  /** Called by the files with the later scenes. */
  var scenes: (face: Face, pack: Pack) => void;
}

const page = document.documentElement;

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
  const { talk, bars } = film;

  /** How far the film has got. It follows the page with a tiny delay, which takes the steps out of a mouse wheel. */
  let shown = scrollY;
  let opened = 0;
  let before = 0;
  let isAsked = false;

  const paint = (now: number) => {
    isAsked = false;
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
    const come = [0, 1, 2].map((bar) => clamp((now - opened - 120 - bar * 190) / 900)) as Three<number>;
    film.paint(time, now, come);
    questions.reach(time < 1.25);
    if (shown !== scrollY || come[2] < 1 || talk.isWriting || talk.isMoving || !bars.strings.isStill) wake();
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

  // The strings can be struck once more at the end.
  find(stage, ".window").addEventListener("pointerenter", () => {
    for (const bar of [0, 1, 2] as const) {
      setTimeout(() => {
        bars.strings.strike(bar, 1);
        wake();
      }, bar * 110);
    }
  });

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
    script.src = `${face}.js`;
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
