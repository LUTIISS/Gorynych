import { serve } from "./deeds.ts";
import { dress, find } from "./dress.ts";
import { Film, type Pack } from "./film.ts";
import { apply, type Face, type Layout, layoutOf } from "./layout.ts";
import { Questions } from "./questions.ts";
import { furnish } from "./rooms.ts";
import type { Bar } from "./talk.ts";
import { clamp, Clock } from "./time.ts";
import { tune } from "./tunes.ts";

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
  const end = scenes.at(-1)!;
  const clock = new Clock();
  const film = new Film(stage, layout);
  const { talk, dragon } = film;

  /** How far the film has got. It follows the page with a tiny delay, which takes the steps out of a mouse wheel. */
  let shown = scrollY;
  let opened = 0;
  let before = 0;
  let isAsked = false;
  let later = 0;
  /** How high the page is. */
  let high = 0;

  const paint = (now: number) => {
    isAsked = false;
    clearTimeout(later);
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
    film.paint(time, now, now - opened, scrollY, clock.since(scrollY));
    questions.reach(time < 1.25);
    if (shown !== scrollY || talk.isWriting || talk.isMoving || !dragon.isStill) return wake();
    const next = dragon.next(now) - now;
    if (next < 1e5) later = window.setTimeout(wake, next);
  };
  /** The scenes that can be seen. While there are only rooms nothing is painted, also when the stage waits behind them. */
  const seen = new Set<Element>([scenes[0]!]);
  const wake = () => {
    if (isAsked || seen.size === 0) return;
    isAsked = true;
    requestAnimationFrame(paint);
  };
  const watcher = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) seen[isIntersecting ? "add" : "delete"](target);
      // The fire burns only while it can be seen.
      end.classList.toggle("near", seen.has(end));
      wake();
    },
    { rootMargin: "20% 0px" },
  );
  for (const scene of scenes) watcher.observe(scene);
  /** Safari lets the page be pulled over its end. Whoever sleeps there is pushed. */
  const push = () => (dragon.pushed = Math.max(0, scrollY + innerHeight - high));
  /** Where the scenes are on the page. The last one goes down when somebody opens an answer above it. */
  const locate = () => {
    high = page.scrollHeight;
    push();
    clock.measure(scenes);
    film.findEnd();
    wake();
  };
  const measure = () => {
    film.fit(layout);
    locate();
  };

  const questions = new Questions(talk, (round, onOver) => {
    talk.ask(round, clock.at(scrollY), performance.now(), onOver);
    wake();
  });

  /** When somebody has last done something here, and whether it is the keyboard that they read with. */
  let busy = 0;
  let isByKeys = false;
  /** When two of the three have last fired at one another, and how long they keep the peace. Each time it is longer. */
  let [played, peace] = [0, 0];
  const isAtRest = (now: number) => clock.at(scrollY) < 0.5 && !talk.isWriting && !isByKeys && now - busy > 2000;
  const hasPointer = matchMedia("(hover: hover)").matches;
  // Now and then one of the three blinks, or begins to play with its neighbor before somebody who only looks.
  const stir = () => {
    const [now, bar] = [performance.now(), Math.floor(Math.random() * 3) as Bar];
    if (!document.hidden) {
      if (isAtRest(now) && now - played > peace) {
        dragon.duel(bar, now);
        [played, peace, isOwnIdea] = [now, Math.max(12_000, peace * 1.7), true];
        // A finger does not feel beforehand that a head is hot, so every other time the head shows it.
      } else if (!hasPointer && isAtRest(now) && !dragon.jokes.isOn && Math.random() < 0.5) dragon.simmer(bar, now);
      else dragon.blink(bar, now);
      wake();
    }
    setTimeout(stir, 3000 + Math.random() * 5000);
  };
  setTimeout(stir, 7000);
  /** What they have begun by themselves is over as soon as somebody scrolls or takes the keyboard. What one has set off goes on. */
  let isOwnIdea = false;
  const calm = () => {
    if (isOwnIdea) dragon.jokes.hush();
    isOwnIdea = false;
  };
  addEventListener("keydown", () => {
    isByKeys = true;
    calm();
  });
  for (const type of ["wheel", "pointerdown"] as const) addEventListener(type, () => (isByKeys = false), { passive: true });
  // They look after the pointer. After a finger as well, and then along with the page that it moves.
  let isFinger = false;
  const follow = ({ pointerType, clientX, clientY }: PointerEvent) => {
    const now = (busy = performance.now());
    isFinger = pointerType !== "mouse";
    dragon.gaze.follow([clientX, clientY], now);
    dress(page, "cursor", !isFinger && dragon.isWithin(now) ? "pointer" : "");
    wake();
  };
  addEventListener("pointermove", follow, { passive: true });
  addEventListener("pointerdown", follow, { passive: true });
  let last = scrollY;
  const goAlong = () => {
    if (isFinger && scrollY !== last) dragon.gaze.along(Math.sign(scrollY - last), performance.now());
    if (scrollY !== last) calm();
    last = scrollY;
    busy = performance.now();
    push();
    wake();
  };
  // A finger that scrolls does not press anything: the browser takes it away before it goes up.
  addEventListener("pointerup", (event) => {
    if ((event.target as Element).closest?.("a, button")) return;
    follow(event);
    // Whoever has set two of them off has seen it, and they do not begin by themselves soon after.
    if (!dragon.touch(performance.now())) return;
    [played, peace, isOwnIdea] = [busy, Math.max(12_000, peace), false];
  });

  // They look up when somebody is about to take them along, and salute when it happens.
  const lookUp = () => {
    for (const bar of [0, 1, 2] as const) {
      setTimeout(() => {
        dragon.look(bar, performance.now());
        wake();
      }, bar * 110);
    }
  };
  for (const get of document.querySelectorAll(".get")) {
    get.addEventListener("pointerenter", lookUp);
    get.addEventListener("click", () => {
      dragon.jokes.salute(performance.now());
      wake();
    });
  }

  addEventListener("scroll", goAlong, { passive: true });
  measure();
  void document.fonts.ready.then(measure);
  new ResizeObserver(() => {
    const next = sizeOf();
    if (next.width === layout.width && next.height === layout.height) return locate();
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
    // The later scenes speak the language of the page, so they lie beside it and not beside this file.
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
// The rooms after it do not need it.
furnish();
serve();
tune();
// Who asks for less motion, or no longer does, gets the other page.
matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => location.reload());
