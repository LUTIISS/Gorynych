import type { Words } from "./text.ts";

/**
 * The desktop of a Mac: once with the companion on its Dock, over the shop that somebody has open in Safari, and around every window of the app
 * that shows something new. All of it has the measures of macOS in its own points, taken from a picture of a real screen
 * (scripts/desktop/film.sh), and only the wallpaper is ours. He, his balloon and the slate are as the app has them: the figure and the slate are its
 * own, and the balloon has the measures of apps/mac/src/companion/balloon.rs.
 */

export interface Ready {
  /** The app on its sheet, as it stands in the Dock, and what it shows in the menu bar: by itself, and when somebody needs the person. */
  mark: string;
  signs: Record<"calm" | "needed", string>;
  /** Leads to the pictures of the programs in the Dock (site/mac). */
  up: string;
  /** The card for a task, as it was taken down. */
  slate: string;
}

const HILLS = [
  "M0 470C220 380 420 420 640 470C880 524 1120 380 1440 430V900H0Z",
  "M0 590C260 520 460 620 720 590C980 560 1180 500 1440 570V900H0Z",
  "M0 720C300 640 520 730 800 700C1080 670 1240 640 1440 700V900H0Z",
  "M0 830C360 770 700 850 1000 810C1200 784 1320 790 1440 806V900H0Z",
];
const hills = `<svg class="hills" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--dawn)"/><stop offset="1" style="stop-color:var(--mist)"/></linearGradient></defs>
<path d="M0 0H1440V900H0Z" fill="url(#sky)"/>${HILLS.map((way, place) => `<path d="${way}" style="fill:var(--hill-${place + 1})"/>`).join("")}</svg>`;

/** A sign in points: its size, and what is drawn in it. */
const sign = (wide: number, high: number, inside: string, name = "") =>
  `<svg${name && ` class="${name}"`} width="${wide}" height="${high}" viewBox="0 0 ${wide} ${high}" aria-hidden="true">${inside}</svg>`;
/** Drawn with a pen of this width, and not filled. */
const line = (width: number, way: string, more = "") => `<path d="${way}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${more}/>`;

const APPLE = sign(13, 16, `<path transform="translate(-1.6 -.1) scale(.67)" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/>`);
const BATTERY = sign(25, 12, `<rect x=".5" y=".5" width="21" height="11" rx="3.4" fill="none" stroke="currentColor" opacity=".45"/><rect x="2" y="2" width="18" height="8" rx="2"/><path d="M23 4v4c.8-.3 1.4-1.1 1.4-2S23.8 4.3 23 4z" opacity=".5"/>`, "battery");
const WIFI = sign(17, 12, `${line(1.8, "M1.2 4.3a10.3 10.3 0 0 1 14.6 0M3.9 7.1a6.5 6.5 0 0 1 9.2 0")}<path d="M8.5 11.8 6.2 9.5a3.25 3.25 0 0 1 4.6 0z"/>`, "wifi");
const SEARCH = sign(12, 12, `<circle cx="4.8" cy="4.8" r="4.1" fill="none" stroke="currentColor" stroke-width="1.35"/>${line(1.6, "M8 8l3 3")}`, "search");
const CONTROL = sign(13, 13, `<g transform="scale(.9286)"><rect x=".65" y=".65" width="12.7" height="5.2" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="2" y="2" width="4.9" height="2.5" rx="1.25"/><path fill-rule="evenodd" d="M3.25 7.6h7.5a3.2 3.2 0 0 1 0 6.4h-7.5a3.2 3.2 0 0 1 0-6.4zM10.7 9.1a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z"/></g>`, "control");

const SHIELD = "M6.5.5c1.7 1.2 3.7 1.8 5.7 1.9v4.7c0 3.5-2.3 6-5.7 7.3C3.1 13.1.8 10.6.8 7.1V2.4C2.8 2.3 4.8 1.7 6.5.5z";
/** The VPN of the person as its program shows it up there. It belongs to nobody, and a press switches it off and on (vpn.ts). */
const shield = `<button type="button" class="shield" role="switch" aria-checked="true">${sign(13, 15, `<path fill-rule="evenodd" d="${SHIELD}M5.9 10.2 9.7 5.9 8.7 5 5.8 8.3 4.3 6.8 3.4 7.8z"/>`)}${sign(13, 15, `<path fill-rule="evenodd" d="${SHIELD}M4.1 5.3 5.5 6.7 4.1 8.1 5.1 9.1 6.5 7.7 7.9 9.1 8.9 8.1 7.5 6.7 8.9 5.3 7.9 4.3 6.5 5.7 5.1 4.3z"/>`)}VPN</button>`;

/** `menu`: the name of the program that is in front, and its menus. `first`: what else stands among the signs. */
const bar = ({ desk: { time: [day, clock] } }: Words, signs: Ready["signs"], [name, ...menu]: string[], first = "") => `<div class="bar"${first ? "" : ' aria-hidden="true"'}>
${APPLE}<b>${name}</b>${menu.map((one) => `<span>${one}</span>`).join("")}
<span class="signs">${first}<i class="calm">${signs.calm}</i><i class="needed">${signs.needed}</i>${BATTERY}${WIFI}${SEARCH}${CONTROL}<span class="time">${day}<b>${clock}</b></span></span>
</div>`;

/** The programs of macOS, by the names of their pictures. The day stands on the calendar, as it does on every Mac. */
const PROGRAMS = ["finder", "safari", "mail", "notes", "calendar", "music", "terminal"] as const;
type Program = (typeof PROGRAMS)[number];

/** `open`: whose window stands above it, besides that of the files, which is always there. */
const dock = ({ desk: { day } }: Words, { mark, up }: Pick<Ready, "mark" | "up">, open?: Program) => {
  const picture = (name: string) => `<img src="${up}mac/${name}.webp" alt="" width="50" height="50">`;
  const program = (name: Program) => {
    const runs = name === "finder" || name === open ? ' class="open"' : "";
    return `<span${runs}>${name === "calendar" ? `${picture("sheet")}<b>${day}</b><b>24</b>` : picture(name)}</span>`;
  };
  return `<div class="dock" aria-hidden="true">${PROGRAMS.map(program).join("")}<span class="open own">${mark}</span><i></i><span class="bin">${picture("trash")}</span></div>`;
};

interface App {
  name: string;
  /** How it was taken down. */
  page: string;
  /** Up in the menu bar stands the shield of a VPN. */
  hasShield?: boolean;
  /** Where the page itself is on a phone there is room only for the corner of the screen, with the window of one chat. */
  isCorner?: boolean;
}

/** Close, put away, make larger. */
const LIGHTS = "<i></i><i></i><i></i>";

/** The app where it lives. */
export const mac = (text: Words, ready: Omit<Ready, "slate">, { name, page, hasShield, isCorner }: App) => `<div class="desk${isCorner ? " corner" : ""}">
${hills}
${bar(text, ready.signs, [name, ...text.desk.ours], hasShield ? shield : "")}
<div class="window"><div class="app">${page}</div><div class="buttons" aria-hidden="true">${LIGHTS}</div></div>
${isCorner ? "" : `<div class="shelf">${dock(text, ready)}</div>`}
</div>`;

const SAFARI = {
  side: sign(19, 15, line(1.4, "M4.2.8h10.6a3.4 3.4 0 0 1 3.4 3.4v6.6a3.4 3.4 0 0 1-3.4 3.4H4.2a3.4 3.4 0 0 1-3.4-3.4V4.2A3.4 3.4 0 0 1 4.2.8zM7.1.9v13.2") + line(1.1, "M2.9 4.2h2M2.9 6.5h2M2.9 8.8h2")),
  down: sign(10, 6, line(1.8, "M1 1l4 4 4-4")),
  back: sign(8, 14, line(1.7, "M7 1 1 7l6 6")),
  on: sign(8, 14, line(1.7, "M1 1l6 6-6 6")),
  reader: sign(12, 14, line(1.2, "M2.3.7h7.4a1.6 1.6 0 0 1 1.6 1.6v3a1.6 1.6 0 0 1-1.6 1.6H2.3A1.6 1.6 0 0 1 .7 5.3v-3A1.6 1.6 0 0 1 2.3.7zM.7 10h10.6M.7 13h7.6")),
  again: sign(13, 14, line(1.2, "M8.3 3.3 5.6.7M8.3 3.3 5.6 5.9M8.3 3.3H6.5a5 5 0 1 0 5 5")),
  share: sign(14, 18, line(1.5, "M7 11.2V1.2M3.9 4.1 7 1l3.1 3.1M4.3 6.9H3.2A2.3 2.3 0 0 0 .9 9.2v5.6a2.3 2.3 0 0 0 2.3 2.3h7.6a2.3 2.3 0 0 0 2.3-2.3V9.2a2.3 2.3 0 0 0-2.3-2.3H9.7")),
  plus: sign(14, 14, line(1.6, "M7 .8v12.4M.8 7h12.4")),
  tabs: sign(18, 18, line(1.6, "M7.3 5.3h7.5a2.2 2.2 0 0 1 2.2 2.2v7.3a2.2 2.2 0 0 1-2.2 2.2H7.3a2.2 2.2 0 0 1-2.2-2.2V7.5a2.2 2.2 0 0 1 2.2-2.2zM5 12.9H3.2A2.2 2.2 0 0 1 1 10.7V3.2A2.2 2.2 0 0 1 3.2 1h7.5a2.2 2.2 0 0 1 2.2 2.2v2")),
};

const mug = ([body, inside, handle]: readonly string[]) => `<svg viewBox="0 0 200 180"><ellipse cx="96" cy="164" rx="70" ry="9" style="fill:var(--shop-ink)" opacity=".12"/>
<path d="M34 40H150L142 140Q140 158 122 158H62Q44 158 42 140Z" fill="${body}"/><path d="M34 40H150L147 78Q92 96 37 78Z" fill="${inside}"/>
<path d="M149 62H166Q184 62 184 84Q184 112 158 114L146 114L147 100H156Q169 98 169 85Q169 76 160 76H148Z" fill="${handle}"/></svg>`;
const MUGS = [["#b5735a", "#7d4a3a", "#8f5746"], ["#8d8f86", "#5c5f58", "#6f726a"], ["#4a443f", "#2b2521", "#383230"]] as const;
const CART = `<svg width="20" height="20" viewBox="0 0 24 24">${line(1.8, "M5 8h14l-1 12H6zM9 8V7a3 3 0 0 1 6 0v1")}</svg>`;

/** The shop that the agents work on, open in Safari: the same page as in scripts/desktop/shop. */
const safari = ({ desk: words }: Words) => `<div class="safari" aria-hidden="true">
<div class="buttons">${LIGHTS}</div>
<p class="tools"><span>${SAFARI.side}${SAFARI.down}</span><span class="ways">${SAFARI.back}<i></i>${SAFARI.on}</span>
<span class="address">${SAFARI.reader}localhost:8080${SAFARI.again}</span><span>${SAFARI.share}${SAFARI.plus}${SAFARI.tabs}</span></p>
<p class="head"><b>${words.shop}</b>${words.ways.map((way) => `<span>${way}</span>`).join("")}<em>${CART}<i>3</i></em></p>
<div class="first"><div><h4>${words.mug}</h4><p>${words.more}</p><b>${words.choose}</b></div>${mug(MUGS[0])}</div>
<div class="goods">${words.shelf.map(([name, price], place) => `<div>${mug(MUGS[place]!)}<b>${name}</b><span>${price}</span></div>`).join("")}</div>
</div>`;

/** One line, what it is about, and what one can press. Whatever does nothing here is only drawn. */
const balloon = (name: "asks" | "over", { desk: words }: Words) => {
  const who = name === "asks" ? words.asks : words.over;
  const keys =
    name === "asks"
      ? `<button type="button" data-key="allow">${words.allow}</button><button type="button" data-key="deny">${words.deny}</button><span aria-hidden="true">${words.open}</span>`
      : `<span class="quiet" aria-hidden="true">${words.open}</span><button type="button" data-key="goOn">${words.goOn}</button>`;
  return `<div class="balloon" data-when="${name}" role="group" aria-label="${words.chat}: ${who}">
<p><b>${words.chat}</b>: ${who}</p>
${name === "asks" ? `<code>${words.command}</code>` : ""}
<div class="keys">${keys}</div>
<button type="button" class="cross" data-key="hush" aria-label="${words.close}">×</button>
</div>`;
};

export const desk = (text: Words, ready: Ready) => `<div class="desk" data-shows="asks">
${hills}
${bar(text, ready.signs, text.desk.menu)}
${safari(text)}
<div class="shelf">
${dock(text, ready, "safari")}
<div class="he">
${balloon("asks", text)}
${balloon("over", text)}
<div class="slate" data-when="slate" aria-hidden="true">${ready.slate}</div>
<button type="button" class="figure" data-key="slate" aria-label="${text.desk.he}"></button>
</div>
</div>
</div>`;
