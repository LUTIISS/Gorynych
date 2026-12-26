import { camp } from "./camp.ts";
import { culprit } from "./culprit.ts";
import { product } from "./product.ts";
import { ledge, rooms } from "./rooms-page.ts";
import { type Language, languages, type SceneName, sceneNames, texts, type Words } from "./text.ts";

/** What the build has made ready: the mark, the styles, the first script and the first screen of the window. */
export interface Ready {
  mark: string;
  styles: string;
  early: string;
  /** The first screen, as the Mac and as the phone show it. */
  wide: string;
  phone: string;
  /** One of the companions of the app, asleep on a stove. */
  sleeper: string;
}

/** A short word does not stay behind at the end of a line. */
const together = (words: string) => words.replace(/(?<=^|[\s«(])([а-яё]{1,2}|для|без|что|как)\s/giu, "$1 ");
const escape = (words: string) =>
  together(words).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

const download = `${product.repository}/releases/latest/download/${product.download}`;
/** Where the page of a language is, seen from the root. */
export const folderOf = (language: Language) => (language === languages[0] ? "" : `${language}/`);
export const nameIn = (language: Language) => (language === "ru" ? product.name : product.latin);

/** The download. On the first screen it says what a Mac needs for it, and at the end where the source is. */
const ways = (text: Words, isFirst: boolean) => `<div class="ways">
<a class="get" href="${download}">${escape(text.download)}</a>
${isFirst ? `<p class="needs">${escape(text.needs)}</p>` : `<a class="quiet-link" href="${product.repository}">${escape(text.source)}</a>`}
</div>`;

/** The picture of a scene, for the page without the film. In the film the same is told in words to those who listen. */
const still = (name: SceneName, picture: string, isFirst: boolean) => `<picture class="still">
<source media="(min-width: 700px)" srcset="stills/${name}-wide.webp" width="2004" height="1620">
<img src="stills/${name}-phone.webp" width="780" height="1860" alt="${escape(picture)}"
${isFirst ? "" : 'loading="lazy"'}>
</picture>`;

/** With this scene the film goes on after the rooms in its middle, which have a row of their own. */
const SECOND = 4;

/** `mark` is the sign on its sheet, which stands in the last scene. */
const scene = (text: Words, mark: string) => (name: SceneName, place: number) => {
  const { title, words, picture } = text.scenes[name];
  const [isFirst, isLast] = [place === 0, place === sceneNames.length - 1];
  const tag = isFirst ? "h1" : "h2";
  const kind = place === SECOND ? " opens" : [SECOND, sceneNames.length - 1].includes(place + 1) ? " closes" : "";
  return `<section class="scene${kind}" id="${name}" style="--place:${place + (place < SECOND ? 1 : 2)}" aria-labelledby="${name}-title">
${isLast ? `${camp()}<div class="nest">${mark}</div>` : ""}
<div class="words">
<${tag} id="${name}-title">${escape(title).replace("\n", "<br> ")}</${tag}>
<p class="lead">${escape(words)}</p>
<p class="told unseen">${escape(picture)}</p>
${isFirst || isLast ? ways(text, isFirst) : ""}
</div>
${isLast ? ledge(name) : still(name, picture, isFirst)}
</section>`;
};

const screen = (face: "wide" | "phone", html: string) =>
  `<div class="screen" data-face="${face}" data-quiet inert aria-hidden="true">
<template shadowrootmode="open">${html}</template>
</div>`;

/** What belongs to the phone and not to the app: the locked screen with a notice, and the line at the top. */
const phoneItself = ({ lock }: Words, mark: string) => `<div class="lock" aria-hidden="true">
<p class="day">${escape(lock.day)}</p>
<p class="time">${escape(lock.time)}</p>
<div class="notice">${mark}
<div>
<p><b>${escape(lock.chat)}</b><span>${escape(lock.now)}</span></p>
<p>${escape(lock.who)}</p>
<p>${escape(lock.what)}</p>
</div>
</div>
</div>
<div class="island" aria-hidden="true">
<b>${escape(lock.time)}</b><i></i>
<svg viewBox="0 0 52 12">
<path d="M1 8.5h2v3H1zM5 6.5h2v5H5zM9 4h2v7.5H9zM13 1h2v10.5h-2zM27 3.5h13v5H27z"/>
<path d="M27.5 1.5h17A2.5 2.5 0 0 1 47 4v4a2.5 2.5 0 0 1-2.5 2.5h-17A2.5 2.5 0 0 1 25 8V4a2.5 2.5 0 0 1 2.5-2.5zM49 4.5v3"
fill="none" stroke="currentColor"/>
</svg>
</div>`;

const stage = (text: Words, { mark, wide, phone }: Ready) => `<div class="stage">
<div class="plate"></div>
<svg class="necks" aria-hidden="true"></svg>
<div class="window" role="group" aria-label="${escape(text.ready)}">
<div class="bezel"></div>
<div class="view">
${screen("wide", wide)}
${screen("phone", phone)}
<div class="lights" aria-hidden="true"><i></i><i></i><i></i></div>
${phoneItself(text, mark)}
</div>
</div>
<p class="unseen" role="status" data-thinking="${escape(text.thinking)}"></p>
${boards}
</div>`;

/** The board is there twice, so that its cards can fly before the rest of it comes. */
const boards = `<template class="only-cards"><style>
.body { background: none !important }
.body * { visibility: hidden }
:host([data-face=wide]) .body * { overflow: visible !important }
:host(:not([data-off])) li:has([data-chat]), :host(:not([data-off])) li:has([data-chat]) * { visibility: visible }
</style></template>
<template class="no-cards"><style>
li:has([data-chat]), li:has([data-chat]) * { visibility: hidden }
</style></template>`;

/** Every language says where the others are. Whoever reads none of them gets the last one. */
const alternates = () =>
  [...languages.map((one) => [one, folderOf(one)]), ["x-default", folderOf(languages.at(-1)!)]]
    .map(([language, folder]) => `<link rel="alternate" hreflang="${language}" href="${product.address}/${folder}">`)
    .join("\n");

/** The way to the same page in another language: in the head, where there is room for it, and at the end. */
const others = (own: Language, up: string) =>
  languages
    .filter((one) => one !== own)
    .map((one) => {
      const address = up + folderOf(one);
      return `<a class="quiet-link tongue" href="${address}" hreflang="${one}" lang="${one}">${texts[one].language}</a>`;
    })
    .join("\n");

export function page(language: Language, ready: Ready): string {
  const text = texts[language];
  const up = folderOf(language) ? "../" : "";
  const scenes = sceneNames.map(scene(text, ready.mark));
  const [first, last] = [scenes.shift(), scenes.pop()];
  const [between, after] = rooms(text, ready.sleeper, up, escape);
  const address = `${product.address}/${folderOf(language)}`;
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escape(text.title)}</title>
<meta name="description" content="${escape(text.description)}">
<meta name="theme-color" content="#2b2c2e">
<meta name="color-scheme" content="dark">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${escape(nameIn(language))}">
<meta property="og:title" content="${escape(text.title)}">
<meta property="og:description" content="${escape(text.description)}">
<meta property="og:url" content="${address}">
<meta property="og:image" content="${address}picture.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${escape(text.picture)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${address}">
${alternates()}
<link rel="icon" href="${up}icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${up}icon.png">
<style>${ready.styles}</style>
<script>${ready.early}</script>
</head>
<body>
<div class="ground"></div>
<a class="skip" href="#yours">${escape(text.skip)}</a>
<main>
<div class="film">
<header class="head">
<span class="name">${ready.mark}${escape(nameIn(language))}</span>
${others(language, up)}
<a class="get" href="${download}">${escape(text.download)}</a>
</header>
${first}
${stage(text, ready)}
${scenes.slice(0, SECOND - 1).join("\n")}
<link rel="stylesheet" href="${up}rooms.css">
<div class="between" style="--place:${SECOND + 1}">
${between}
</div>
${scenes.slice(SECOND - 1).join("\n")}
</div>
${after}
${asked(text.asked)}
${last}
</main>
<footer class="foot">
<p class="apart">${escape(text.apart)}</p>
${others(language, up)}
</footer>
<script src="${up}site.js" defer onerror="document.documentElement.classList.remove('live','able')"></script>
</body>
</html>
`;
}

/**
 * Two columns with an end of their own, so that an answer moves only what is below it. The answer has the name and not the
 * question: a browser opens what an address like /#delete leads into.
 */
const asked = ({ title, questions }: Words["asked"]) => {
  const half = Math.ceil(questions.length / 2);
  const column = (some: typeof questions) => `<div>
${some
  .map(
    ({ id, ask, answer }) => `<details>
<summary>${escape(ask)}</summary>
<p id="${id}">${escape(answer).replace(/`(.+?)`/g, "<code>$1</code>")}</p>
</details>`,
  )
  .join("\n")}
</div>`;
  return `<section class="room-part" id="asked" aria-labelledby="ask">
<h2 id="ask">${escape(title)}</h2>
${ledge("asked")}
<div class="asked">
${column(questions.slice(0, half))}
${column(questions.slice(half))}
</div>
</section>`;
};

/** What GitHub Pages shows where nothing is. It may be asked for from any depth, so it knows its way by itself. */
export const missing = ({ styles }: Pick<Ready, "styles">) => `<!doctype html>
<html lang="${languages[0]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<base href="/">
<title>${escape(texts[languages[0]!].missing.title)}</title>
<meta name="theme-color" content="#2b2c2e">
<meta name="color-scheme" content="dark">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<style>${styles}</style>
</head>
<body>
<div class="ground"></div>
<main class="missing">
${culprit(escape(texts[languages[0]!].missing.picture))}
${languages
  .map((language, place) => {
    const { title, words, back } = texts[language].missing;
    const tag = place === 0 ? "h1" : "h2";
    return `<div lang="${language}">
<${tag}>${escape(title)}</${tag}>
<p class="lead">${escape(words)}</p>
<a class="quiet-link" href="${folderOf(language) || "./"}">${escape(back)}</a>
</div>`;
  })
  .join("\n")}
</main>
</body>
</html>
`;

/** For those who look through the web: what there is, and in which languages. */
export const sitemap = () => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${languages
  .map((one) => {
    const links = alternates().replaceAll("<link ", "<xhtml:link ").replaceAll('">', '"/>');
    return `<url><loc>${product.address}/${folderOf(one)}</loc>\n${links}\n</url>`;
  })
  .join("\n")}
</urlset>
`;
export const robots = () => `User-agent: *
Allow: /

Sitemap: ${product.address}/sitemap.xml
`;
