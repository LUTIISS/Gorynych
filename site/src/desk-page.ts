import type { Sign } from "./looks.ts";
import type { Words } from "./text.ts";

/**
 * The desktop of a Mac: once with the companion on its Dock, and around every window of the app that shows something new. He, his balloon and
 * the slate are as the app has them: the figure and the slate are its own, and the balloon has the measures of
 * apps/mac/src/companion/balloon.rs. Everything else is there so that one sees where all of it stands, and belongs to nobody: hills, a program
 * that is not sold anywhere, and signs of the app.
 */

export interface Ready {
  /** The sign of the app on its sheet. */
  mark: string;
  signs: Record<Sign, string>;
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

/** What stands on the Dock beside us, each on a sheet of its own colour. */
const DOCK: [Sign, string][] = [
  ["Folder", "#7b8a84"],
  ["Globe", "#5d8272"],
  ["Mail", "#a5624c"],
  ["CalendarDays", "#8a5a6c"],
  ["Image", "#6f7f5b"],
  ["Music", "#93505a"],
  ["PenTool", "#3f4643"],
  ["SquareTerminal", "#565a5c"],
];

/** What lies in the picture that somebody draws there, and how deep. */
const LAYERS: [Sign, number][] = [["Frame", 0], ["Square", 1], ["Type", 2], ["Circle", 2], ["Square", 1], ["Image", 2], ["Type", 2], ["Square", 1]];

const MUG = `<svg viewBox="0 0 200 180"><ellipse cx="96" cy="164" rx="70" ry="9" style="fill:var(--pen)" opacity=".12"/>
<path d="M34 40H150L142 140Q140 158 122 158H62Q44 158 42 140Z" fill="#b5735a"/><path d="M34 40H150L147 78Q92 96 37 78Z" fill="#7d4a3a"/>
<path d="M149 62H166Q184 62 184 84Q184 112 158 114L146 114L147 100H156Q169 98 169 85Q169 76 160 76H148Z" fill="#8f5746"/></svg>`;

/** What the person works in while the agents work. */
const program = ({ desk: words }: Words, signs: Ready["signs"]) => `<div class="program" aria-hidden="true">
<div class="title"><i></i><i></i><i></i><b>${words.program}</b></div>
<div class="layers"><p>${signs.Layers}${words.layers}</p>${LAYERS.map(([sign, deep], place) => `<p${place === 3 ? ' class="on"' : ""} style="padding-left:${8 + deep * 13}px">${signs[sign]}${words.layer[place]}</p>`).join("")}</div>
<div class="canvas"><div class="paper">
<p class="head"><b>${words.shop}</b>${words.ways.map((way) => `<span>${way}</span>`).join("")}<em>${signs.Square}<i>3</i></em></p>
<div class="week"><div><h4>${words.mug}</h4><p>${words.more}</p><span>${words.choose}</span></div>${MUG}</div>
</div></div>
</div>`;

const bar = ({ desk: words }: Words, signs: Ready["signs"], menu = words.menu, first = "") => `<div class="bar"${first ? "" : ' aria-hidden="true"'}>
${menu.map((one, place) => (place === 0 ? `<b>${one}</b>` : `<span>${one}</span>`)).join("")}
<span class="signs">${first}${signs.Search}${signs.Wifi}${signs.BatteryFull}<span>${words.time}</span></span>
</div>`;

/** The VPN of the person as its program shows it up there. It belongs to nobody, and a press switches it off and on (vpn.ts). */
const shield = (signs: Ready["signs"]) =>
  `<button type="button" class="shield" role="switch" aria-checked="true">${signs.ShieldCheck}${signs.ShieldOff}VPN</button>`;

/** `open`: whose window stands above it, besides that of the files, which is always there. */
const dock = ({ mark, signs }: Pick<Ready, "mark" | "signs">, open?: Sign) => {
  const runs = (sign: Sign) => (sign === "Folder" || sign === open ? ' class="open"' : "");
  return `<div class="dock" aria-hidden="true">${DOCK.map(([sign, color]) => `<span${runs(sign)} style="background:${color}">${signs[sign]}</span>`).join("")}<span class="open">${mark}</span><i></i><span class="bin">${signs.Trash2}</span></div>`;
};

interface App {
  name: string;
  /** How it was taken down, and the width that it believes to have. */
  page: string;
  wide: number;
  /** Up in the menu bar stands the shield of a VPN. */
  hasShield?: boolean;
  /** Where the page itself is on a phone there is room only for the corner of the screen, with the window of one chat. */
  isCorner?: boolean;
}

/** The app where it lives. */
export const mac = (text: Words, { mark, signs }: Pick<Ready, "mark" | "signs">, { name, page, wide, hasShield, isCorner }: App) => `<div class="desk${isCorner ? " corner" : ""}">
${hills}
${bar(text, signs, [name, ...text.desk.ours], hasShield ? shield(signs) : "")}
<div class="window" style="--wide:${wide}"><div class="app">${page}</div><div class="buttons" aria-hidden="true"><i></i><i></i><i></i></div></div>
${isCorner ? "" : `<div class="shelf">${dock({ mark, signs })}</div>`}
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
${bar(text, ready.signs)}
${program(text, ready.signs)}
<div class="shelf">
${dock(ready, "PenTool")}
<div class="he">
${balloon("asks", text)}
${balloon("over", text)}
<div class="slate" data-when="slate" aria-hidden="true">${ready.slate}</div>
<button type="button" class="figure" data-key="slate" aria-label="${text.desk.he}"></button>
</div>
</div>
</div>`;
