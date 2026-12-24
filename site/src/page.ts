import { product } from "./product.ts";
import { type SceneName, sceneNames, text } from "./text.ts";

/** What the build has made ready: the styles, the first script and the first screen of the window. */
export interface Ready {
  styles: string;
  early: string;
  /** The first screen, as the Mac and as the phone show it. */
  wide: string;
  phone: string;
}

/** A short word does not stay behind at the end of a line. */
const together = (words: string) => words.replace(/(?<=^|[\s«(])([а-яё]{1,2}|для|без|что|как)\s/giu, "$1 ");
const escape = (words: string) =>
  together(words).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

const download = `${product.repository}/releases/latest/download/${product.download}`;
/** Messengers want the whole address of a picture. */
const whole = (file: string) => (product.address ? `${product.address}/${file}` : file);

/** The bars in the colours of the three programs, on their sheet. */
export const mark = `<svg viewBox="0 0 32 32" aria-hidden="true">
<rect width="32" height="32" rx="7" fill="#242428"/>
<path d="M8 6h24v4H8a2 2 0 0 1 0-4z" fill="#e58c63"/>
<path d="M14 14h18v4H14a2 2 0 0 1 0-4z" fill="#2fc6a6"/>
<path d="M20 22h12v4H20a2 2 0 0 1 0-4z" fill="#4f9dff"/>
</svg>`;

const ways = (source: string) => `<div class="ways">
<a class="get" href="${download}">${escape(text.download)}</a>
<a class="quiet-link" href="${product.repository}">${escape(source)}</a>
</div>`;

/** The picture of a scene, for the page without the film. In the film the same is told in words to those who listen. */
const still = (name: SceneName, isFirst: boolean) => `<picture class="still">
<source media="(min-width: 700px)" srcset="stills/${name}-wide.webp" width="2004" height="1620">
<img src="stills/${name}-phone.webp" width="780" height="1860" alt="${escape(text.scenes[name].picture)}"
${isFirst ? "" : 'loading="lazy"'}>
</picture>`;

const scene = (name: SceneName, place: number) => {
  const { title, words, picture } = text.scenes[name];
  const [isFirst, isLast] = [place === 0, place === sceneNames.length - 1];
  const tag = isFirst ? "h1" : "h2";
  return `<section class="scene" id="${name}" style="--place:${place + 1}" aria-labelledby="${name}-title">
${isLast ? '<div class="nest"></div>' : ""}
<div class="words">
<${tag} id="${name}-title">${escape(title)}</${tag}>
<p class="lead">${escape(words)}</p>
<p class="told unseen">${escape(picture)}</p>
${isFirst ? ways(text.source) : isLast ? ways(text.full) : ""}
</div>
${isLast ? "" : still(name, isFirst)}
</section>`;
};

const screen = (face: "wide" | "phone", html: string) =>
  `<div class="screen" data-face="${face}" data-quiet inert aria-hidden="true">
<template shadowrootmode="open">${html}</template>
</div>`;

const { lock } = text;
/** What belongs to the phone and not to the app: the locked screen with a notice, and the line at the top. */
const phoneItself = `<div class="lock" aria-hidden="true">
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

const stage = ({ wide, phone }: Ready) => `<div class="stage">
<div class="plate"></div>
<svg class="bars" aria-hidden="true"></svg>
<div class="window" role="group" aria-label="${escape(text.ready)}">
<div class="bezel"></div>
<div class="view">
${screen("wide", wide)}
${screen("phone", phone)}
<div class="lights" aria-hidden="true"><i></i><i></i><i></i></div>
${phoneItself}
</div>
</div>
<p class="unseen" role="status"></p>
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

export function page(ready: Ready): string {
  const [first, ...others] = sceneNames.map(scene);
  return `<!doctype html>
<html lang="${text.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escape(text.title)}</title>
<meta name="description" content="${escape(text.description)}">
<meta name="theme-color" content="#2b2c2e">
<meta name="color-scheme" content="dark">
<meta property="og:type" content="website">
<meta property="og:title" content="${escape(text.title)}">
<meta property="og:description" content="${escape(text.description)}">
<meta property="og:image" content="${whole("picture.png")}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${escape(text.picture)}">
<meta name="twitter:card" content="summary_large_image">
${product.address ? `<meta property="og:url" content="${whole("")}">\n<link rel="canonical" href="${whole("")}">` : ""}
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icon.png">
<style>${ready.styles}</style>
<script>${ready.early}</script>
</head>
<body>
<div class="ground"></div>
<a class="skip" href="#yours">${escape(text.skip)}</a>
<main class="film">
<header class="head">
<span class="name">${mark}${escape(product.name)}</span>
<a class="quiet-link" href="${product.repository}">${escape(text.source)}</a>
</header>
${first}
${stage(ready)}
${others.join("\n")}
</main>
<footer class="end">
<ul>
${text.notes.map((note) => `<li>${escape(note)}</li>`).join("\n")}
</ul>
<p class="apart">${escape(text.apart)}</p>
</footer>
<script src="site.js" defer onerror="document.documentElement.classList.remove('live')"></script>
</body>
</html>
`;
}
