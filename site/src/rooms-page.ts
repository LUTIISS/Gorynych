import { deedsOf } from "./deeds-page.ts";
import { companions, looks, FIRST, moods, news, sounds } from "./looks.ts";
import { product } from "./product.ts";
import type { Words } from "./text.ts";

/**
 * What comes after the film: the window in every theme, what is new, and what is still in the oven. Everything there is to say stands in
 * the words; the windows are pictures of it and come when somebody is near (rooms.ts).
 */

type Escape = (words: string) => string;

const DAY = "M12 7.2a4.8 4.8 0 1 1 0 9.6 4.8 4.8 0 0 1 0-9.6zM11.1 2h1.8v3h-1.8zM11.1 19h1.8v3h-1.8zM2 11.1h3v1.8H2zM19 11.1h3v1.8h-3zM4.3 5.6l1.3-1.3 2.1 2.1-1.3 1.3zM16.3 17.6l1.3-1.3 2.1 2.1-1.3 1.3zM5.6 19.7l-1.3-1.3 2.1-2.1 1.3 1.3zM17.6 7.7l-1.3-1.3 2.1-2.1 1.3 1.3z";
const NIGHT = "M14.6 3.2a9 9 0 1 0 6.2 11.6 7.4 7.4 0 0 1-6.2-11.6z";
const sign = (way: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${way}"/></svg>`;
const heading = (id: string, title: string, escape: Escape) => `<h2 id="${id}-title">${escape(title).replace("\n", "<br> ")}</h2>`;

/** Where the companion is met (walk.ts). */
export const ledge = (name: string) => `<div class="ledge" data-ledge="${name}"></div>`;

/** The window with what belongs to a window of the Mac. The picture is there before it, and stays where there are no scripts. */
const pane = (inside = "", wears = "") => `<div class="pane"${wears && ` data-wears="${wears}"`}>${inside}</div>`;

const wardrobe = ({ looks: words }: Words, escape: Escape) => `<div class="wardrobe" hidden>
<div class="swatches" role="group" aria-label="${escape(words.group)}">
${looks
  .map(
    (look) => `<button type="button" class="swatch" data-look="${look}" aria-pressed="${look === FIRST}">
<span class="small" data-wears="${look}"><i></i><b></b></span>${escape(words.themes[look])}</button>`,
  )
  .join("\n")}
</div>
<div class="hours" role="group" aria-label="${escape(words.time)}">
<button type="button" data-hour="day" aria-pressed="false">${sign(DAY)}${escape(words.day)}</button>
<button type="button" data-hour="night" aria-pressed="true">${sign(NIGHT)}${escape(words.night)}</button>
</div>
</div>`;

const looksOf = (text: Words, escape: Escape) => {
  const { looks: words } = text;
  return `<section class="room-part" id="looks" aria-labelledby="looks-title">
<div class="intro">
<div>
${heading("looks", words.title, escape)}
<p class="lead">${escape(words.words)}</p>
</div>
${wardrobe(text, escape)}
</div>
${pane(
  `<picture class="before">
<source media="(min-width: 700px)" srcset="stills/looks-wide.webp" width="2650" height="1008">
<img src="stills/looks-phone.webp" width="732" height="864" alt="${escape(words.picture)}" loading="lazy">
</picture>
<div class="lights" aria-hidden="true" hidden><i></i><i></i><i></i></div>`,
  FIRST,
)}
<div class="moods" hidden>
<div class="who">
<p><b>${escape(words.companion)}: <span data-says="who" aria-live="polite">${escape(words.heroes[companions[FIRST]])}</span>.</b> ${escape(words.companionWords)}</p>
<button type="button" data-next>${escape(words.next)}</button>
</div>
<div role="group" aria-label="${escape(words.companion)}">
${moods.map((mood) => `<button type="button" data-mood="${mood}" aria-pressed="${mood === "works"}"><span class="figure"></span>${escape(words.moods[mood])}</button>`).join("\n")}
</div>
</div>
</section>`;
};

const newsOf = ({ news: words, out }: Words, escape: Escape) => `<section class="room-part" id="news" aria-labelledby="news-title">
<div class="intro">
${heading("news", words.title, escape)}
<p class="lead">${escape(words.words)}</p>
</div>
<ol class="fresh" data-wears="${looks[0]}" aria-label="${escape(words.list)}" tabindex="0">
${news
  .map((name, place) => {
    const [title, more, hint] = words.items[name] as [string, string, string?];
    return `<li${place === 0 ? ' class="shown"' : ""} data-news="${name}">
<div class="piece">
<h3>${escape(title)}</h3>
<p${name === "vpn" ? ` data-stop="${escape(words.stop)}"` : ""}>${escape(more)}${hint ? ` <span class="hint" hidden>${escape(hint)}</span>` : ""}</p>${name === "desk" ? `\n<button type="button" class="let-out" hidden>${escape(out.let)}</button>` : ""}
</div>
${pane()}
</li>`;
  })
  .join("\n")}
</ol>
<a class="quiet-link all" href="${product.repository}/releases">${escape(words.all)}</a>
${ledge("news")}
</section>`;

const PLAY = `<svg viewBox="0 0 10 12" aria-hidden="true"><path d="M0 0v12l10-6z"/></svg>`;

/** What is smaller than the rest of it. The sounds are those of the app, and nobody hears one without a press. */
const teaOf = ({ tea: words }: Words, up: string, escape: Escape) => {
  const line = ([what, more]: string[], below = "") => `<li><b>${escape(what!)}.</b> ${escape(more!)}${below}</li>`;
  const tunes = sounds.map((name) => `<button type="button" data-sound="${up}sounds/${name}.wav">${PLAY}${escape(words.tunes[name])}</button>`);
  return `<section class="room-part tea" aria-labelledby="tea-title">
<h3 id="tea-title">${escape(words.title)}</h3>
${ledge("tea")}
<ul>
${words.items.map((item) => line(item)).join("\n")}
${line(words.sounds, `<div class="tunes" role="group" aria-label="${escape(words.listen)}" hidden>${tunes.join("")}</div>`)}
</ul>
</section>`;
};

const ovenOf = ({ oven: words }: Words, sleeper: string, escape: Escape) => {
  const list = (title: string, items: string[][]) => `<div>
<h3>${escape(title)}</h3>
<ul>
${items.map(([what, more]) => `<li><b>${escape(what!)}.</b> ${escape(more!)}</li>`).join("\n")}
</ul>
</div>`;
  return `<section class="room-part" id="oven" aria-labelledby="oven-title">
<div class="intro">
<div class="sleeper" aria-hidden="true">${sleeper}</div>
${ledge("oven")}
<div>
${heading("oven", words.title, escape)}
<p class="lead">${escape(words.words)}</p>
</div>
</div>
<div class="shelves">
${list(words.beta, words.betaItems)}
${list(words.soon, words.soonItems)}
</div>
</section>`;
};

/**
 * The two rooms with colour and wood stand in the middle of the film, where eyes are tired of windows, and the others after it. `sleeper` is
 * somebody of the app, asleep on a stove, and `up` leads to where the files for both languages are.
 */
export const rooms = (text: Words, sleeper: string, up: string, escape: Escape): [between: string, after: string] => [
  [looksOf(text, escape), ledge("deeds"), deedsOf(text, up, escape)].join("\n"),
  [newsOf(text, escape), teaOf(text, up, escape), ovenOf(text, sleeper, escape)].join("\n"),
];
