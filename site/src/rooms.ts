import { Desk, type Figures } from "./desk.ts";
import { find } from "./dress.ts";
import { companions, FIRST, type Hero, heroes, type Look, type Mood, type News } from "./looks.ts";
import { Out, type OutWords } from "./out.ts";
import { Walk } from "./walk.ts";
import { seal } from "./screen.ts";

/** What the build has put together for this side of the page: the rooms, their styles, and who lives in them. */
export interface RoomPack {
  /** Colours of every theme, and everybody in the wardrobe: their names, and how they look in what they do. */
  palettes: string;
  names: Record<Hero, string>;
  figures: Figures;
  chat: { styles: string; html: string; moods: Record<"works" | "needed" | "spent", Record<"talk" | "dock", string>> };
  /** Without styles they have those of the chat. The desktop has some of its own, and on it lies a part of the app from the Mac. */
  news: { styles?: string; desk: string; html: Record<News, string> };
  out: OutWords;
}

declare global {
  /** Called by the file with the rooms. */
  var rooms: (pack: RoomPack) => void;
}

type Hour = "day" | "night";
interface Place {
  /** The size the app believes it has, and how large it is shown. */
  wide: number;
  high: number;
  scale: number;
}
type Placing = (wide: number, high: number) => Place;

const page = document.documentElement;
const clamp = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value));
const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A part of the app in a frame of the page. It fills the frame at any size, because the app would do so too. */
class Room {
  readonly host = document.createElement("div");
  readonly root = this.host.attachShadow({ mode: "open" });
  private readonly frame: HTMLElement;

  constructor(frame: HTMLElement, styles: string, html: string, placing: Placing) {
    this.frame = frame;
    this.host.className = "room";
    // It is a picture of what the words beside it say.
    seal(this.host);
    const style = document.createElement("style");
    style.textContent = styles;
    const body = document.createElement("div");
    body.className = "body";
    body.innerHTML = html;
    this.root.append(style, body);
    // In its place before anybody sees it. Otherwise a browser lays all of it out twice, and what is in it jumps.
    this.place(placing);
    frame.append(this.host);
    new ResizeObserver(() => this.place(placing)).observe(frame);
  }

  private place(placing: Placing) {
    const { clientWidth, clientHeight } = this.frame;
    const { wide, high, scale } = placing(clientWidth, clientHeight);
    const { style } = this.host;
    style.width = `${wide}px`;
    for (const name of ["height", "--app-height", "--spacing-app"]) style.setProperty(name, `${high}px`);
    style.transform = `scale(${scale})`;
    this.frame.style.setProperty("--size", scale.toFixed(3));
    this.scroll();
  }

  /** A conversation is read at its end, and everything else where it was taken down. */
  scroll() {
    for (const one of this.root.querySelectorAll<HTMLElement>("[data-scroll]")) {
      if (one.dataset.part === "talk") one.scrollTop = one.scrollHeight;
      else [one.scrollLeft, one.scrollTop] = one.dataset.scroll!.split(" ").map(Number) as [number, number];
    }
  }
}

/** The whole window where there is room for it. On a phone its left end, at a size in which it can be read, as in the picture before it. */
const chatPlace: Placing = (wide, high) => {
  if (!matchMedia("(min-width: 700px)").matches) return { wide: 1240, high: high / 0.74, scale: 0.74 };
  // The app draws beside its field when that has 56rem to itself, with 3 around it and 5 for the side.
  const own = Math.max(1032, wide / clamp(0.8, wide / 1240, 1.12));
  return { wide: own, high: high / (wide / own), scale: wide / own };
};

/** What is new, at a size in which it can be read: so wide is the app in a frame of 848 pixels. */
const wideNews =
  (name: News): Placing =>
  (wide, high) => {
    const own = { desk: 848, back: 940, macs: 1040, now: 1040, bounds: 940 }[name];
    const scale = (848 / own) * clamp(0.66, wide / 848, 1.25);
    return { wide: own, high: high / scale, scale };
  };
/** The app on a phone, a little smaller than it is, or the corner of a desktop. */
const phoneNews =
  (name: News): Placing =>
  (wide, high) => {
    const own = name === "desk" ? 400 : 390;
    return { wide: own, high: high / (wide / own), scale: wide / own };
  };

/** Calls once, some time before one of these can be seen. */
function near(elements: Element[], then: () => void) {
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      then();
    },
    { rootMargin: "120% 0px" },
  );
  for (const element of elements) observer.observe(element);
}

/** Changes the clothes of the page and of all windows in it. Nothing about it is kept: who comes back finds everything as it was. */
class Wardrobe {
  private look: Look = "graphite";
  private hour: Hour = "night";
  private readonly swatches = [...document.querySelectorAll<HTMLButtonElement>("[data-look]")];
  private readonly hours = [...document.querySelectorAll<HTMLButtonElement>("[data-hour]")];
  private readonly pane = find(document, "#looks .pane");
  /** What is new wears what the page wears, and so does whoever is out on it. At first the page has none of the themes. */
  private readonly others: HTMLElement[];
  private readonly onChange: (look: Look) => void;
  private shown: Look = FIRST;
  private spreading: ViewTransition | undefined;

  constructor(others: HTMLElement[], onChange: (look: Look) => void) {
    this.others = others;
    this.onChange = onChange;
    for (const button of this.swatches) button.addEventListener("click", () => this.wear(button, button.dataset.look as Look, this.hour));
    for (const button of this.hours) button.addEventListener("click", () => this.wear(button, this.shown, button.dataset.hour as Hour));
    this.dress();
  }

  private wear(from: HTMLElement, look: Look, hour: Hour) {
    if (look === this.look && look === this.shown && hour === this.hour) return;
    this.look = this.shown = look;
    this.hour = hour;
    if (isStill() || !("startViewTransition" in document)) return this.dress();
    const { left, top, width, height } = from.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + Math.min(height, 64) / 2];
    page.style.setProperty("--from-x", `${x}px`);
    page.style.setProperty("--from-y", `${y}px`);
    page.style.setProperty("--reach", `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
    page.classList.add("wearing");
    const spreading = document.startViewTransition(() => this.dress());
    // Whoever presses the next one does not wait for the end of this one, and that is no mistake.
    spreading.ready.catch(() => {});
    this.spreading = spreading;
    void spreading.finished.then(() => {
      if (this.spreading === spreading) page.classList.remove("wearing");
    });
  }

  private dress() {
    const put = (element: HTMLElement, look: Look) => {
      element.dataset.wears = look;
      if (this.hour === "day") element.dataset.time = "day";
      else delete element.dataset.time;
    };
    // By night the first one is the page as it is.
    if (this.look === "graphite" && this.hour === "night") {
      delete page.dataset.wears;
      delete page.dataset.time;
    } else put(page, this.look);
    put(this.pane, this.shown);
    for (const one of this.others) put(one, this.look);
    for (const button of this.swatches) {
      put(find(button, ".small"), button.dataset.look as Look);
      button.ariaPressed = String(button.dataset.look === this.shown);
    }
    for (const button of this.hours) button.ariaPressed = String(button.dataset.hour === this.hour);
    const bar = document.querySelector<HTMLMetaElement>("meta[name=theme-color]");
    if (bar) bar.content = getComputedStyle(page).backgroundColor;
    this.onChange(this.shown);
  }
}

/** The chat in the window, as it is in every mood, and the companion who shows it. */
class Life {
  private readonly room: Room;
  private readonly pack: RoomPack;
  private readonly buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-mood]")];
  private readonly says = find(document, "[data-says=who]");
  /** The chat as it was taken down is the one in which everything is done. */
  private readonly rest: Record<"talk" | "dock", string>;
  private mood: Mood = "works";
  private who: Hero = companions[FIRST];

  /** `meet`: somebody else is wanted, here and on the desktop. */
  constructor(pack: RoomPack, meet: (who: Hero) => void) {
    this.pack = pack;
    const { styles, html } = pack.chat;
    this.room = new Room(find(document, "#looks .pane"), styles, html, chatPlace);
    const own = (part: "talk" | "dock") => find(this.room.root, `[data-part=${part}]`).outerHTML;
    this.rest = { talk: own("talk"), dock: own("dock") };
    for (const button of this.buttons) button.addEventListener("click", () => this.become(button.dataset.mood as Mood));
    find(document, "[data-next]").addEventListener("click", () => meet(heroes[(heroes.indexOf(this.who) + 1) % heroes.length]!));
    this.become(this.mood);
  }

  meet(who: Hero) {
    this.who = who;
    this.says.textContent = this.pack.names[who];
    this.draw();
  }

  private become(mood: Mood) {
    this.mood = mood;
    const parts = mood === "done" || mood === "sleeps" ? this.rest : this.pack.chat.moods[mood];
    for (const part of ["talk", "dock"] as const) find(this.room.root, `[data-part=${part}]`).outerHTML = parts[part];
    for (const button of this.buttons) button.ariaPressed = String(button.dataset.mood === mood);
    this.room.scroll();
    this.draw();
    this.wait();
  }

  /** In one of the moods Claude waits for a yes, and that is the only thing in the window that can be given. */
  private wait() {
    const { host, root } = this.room;
    const allow = root.querySelector<HTMLElement>("[data-part=allow]");
    seal(host, !allow);
    if (!allow) return;
    for (let one = allow; one.parentElement; one = one.parentElement) {
      for (const other of one.parentElement.children) if (other !== one && other instanceof HTMLElement) seal(other);
    }
    allow.addEventListener("click", () => {
      const isByKeys = allow.matches(":focus-visible");
      this.become("done");
      // The button is gone, and the keyboard goes on where the same can be said.
      if (isByKeys) this.buttons.find(({ dataset }) => dataset.mood === "done")!.focus();
    });
  }

  private draw() {
    const own = this.pack.figures[this.who];
    find(this.room.root, "[data-part=companion]").innerHTML = own[this.mood];
    for (const button of this.buttons) find(button, ".figure").innerHTML = own[button.dataset.mood as Mood];
  }
}

/** Whoever has only a keyboard can move the list of what is new where nothing in it can be reached. The page is written like that. */
function canBeMoved(list: HTMLElement, isSo: boolean) {
  if (isSo) list.tabIndex = 0;
  else list.removeAttribute("tabindex");
}

/**
 * The windows of what is new. Where there is room they take turns in one place, and a press on the words brings the one that belongs to
 * them. On a phone they lie beside each other, and there is nothing to press.
 */
function showNews({ chat, figures, news: { styles = chat.styles, desk: onTheDesk, html } }: RoomPack, isWide: boolean, who: () => Hero, isOut: () => boolean) {
  const list = find(document, ".fresh");
  let desk: Desk | undefined;
  const items = [...list.querySelectorAll<HTMLElement>("[data-news]")];
  canBeMoved(list, !isWide);
  const show = (one: HTMLElement) => {
    // Whoever comes back to the desktop finds it as it was.
    if (one.dataset.news === "desk" && !one.classList.contains("shown")) desk?.begin();
    for (const item of items) {
      item.classList.toggle("shown", item === one);
      item.querySelector("button")?.setAttribute("aria-expanded", String(item === one));
    }
  };
  for (const [place, item] of items.entries()) {
    const name = item.dataset.news as News;
    const pane = find(item, ".pane");
    pane.replaceChildren();
    // One after the other, so that whoever scrolls at this moment does not feel it.
    setTimeout(() => {
      const placing = isWide ? wideNews(name) : phoneNews(name);
      if (name !== "desk") return void new Room(pane, styles, html[name], placing);
      // On a phone as well it is a part of the Mac.
      const { host, root } = new Room(pane, chat.styles + onTheDesk, html[name], placing);
      seal(host, false);
      desk = new Desk(root, figures, who(), isStill());
      desk.leave(isOut());
    }, place * 60);
    const title = find(item, "h3");
    const words = title.textContent!;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = words;
    title.replaceChildren(isWide ? button : words);
    item.onclick = isWide ? () => show(item) : null;
  }
  show(items[0]!);
  return () => desk;
}

/** Nothing moves where nobody looks: a page that is only open does not cost a battery anything (`--moves` in rooms.css). */
function restOutOfSight() {
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) target.classList.toggle("seen", isIntersecting);
  });
  for (const part of document.querySelectorAll(".room-part")) observer.observe(part);
}

/** Everything here is written in the page already. The windows come when somebody is near them. */
export function furnish() {
  restOutOfSight();
  const looks = document.querySelector("#looks");
  if (!looks || !("attachShadow" in Element.prototype)) return;
  // As in rooms.css: from there on what is new has a list beside one large window.
  const wide = matchMedia("(min-width: 1000px)");
  canBeMoved(find(document, ".fresh"), !wide.matches);
  /** Who stands on the field of the chat and who stands on the desktop is one and the same. */
  let who = companions[FIRST];
  let isOut = false;
  let desk: () => Desk | undefined;
  let isFurnished = false;
  globalThis.rooms = (pack) => {
    desk = showNews(pack, wide.matches, () => who, () => isOut);
    if (isFurnished) return;
    isFurnished = true;
    const fresh = find(document, ".fresh");
    // For whoever wants no motion he stays in his window.
    const walk = new Walk(pack.figures, who);
    const goes = (isGone: boolean) => {
      isOut = isGone;
      desk()?.leave(isOut);
      walk.leave(isOut || !out!.isWanted);
    };
    const out = isStill() ? undefined : new Out(pack.figures, pack.out, who, find(document, ".apart"), goes);
    const letOut = find<HTMLButtonElement>(document, ".let-out");
    letOut.hidden = !out;
    letOut.addEventListener("click", () => out?.come());
    const style = document.createElement("style");
    // Names of files in a colour count from the page, wherever that colour is used.
    style.textContent = pack.palettes.replace(/url\("([^":]+)"\)/g, (_, path: string) => `url("${new URL(path, document.baseURI)}")`);
    document.head.append(style);
    const meet = (next: Hero) => {
      who = next;
      life.meet(who);
      desk()?.meet(who);
      out?.meet(who);
      walk.meet(who);
    };
    const life = new Life(pack, meet);
    new Wardrobe(out ? [fresh, out.element] : [fresh], (look) => meet(companions[look]));
    for (const one of looks.querySelectorAll("[hidden]")) one.removeAttribute("hidden");
    looks.querySelector(".before")?.remove();
  };
  const load = () => {
    const script = document.createElement("script");
    script.src = `rooms-${wide.matches ? "wide" : "phone"}.js`;
    // Then the picture stays, and what would have worked does not keep its place.
    script.onerror = () => page.classList.remove("able");
    document.body.append(script);
  };
  // Whoever comes back to the middle of the page, or follows a link there, never passes by the first of them.
  near([looks, find(document, ".fresh")], () => {
    load();
    // Whoever turns the tablet gets the windows for that side.
    wide.addEventListener("change", load);
  });
}
