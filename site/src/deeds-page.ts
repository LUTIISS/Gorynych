import { deeds } from "./looks.ts";
import type { Words } from "./text.ts";

/**
 * Gingerbreads of the app on an old table, the same one over which they are held in the hand. Until somebody reaches for one there is a
 * picture of each, and that is all: the engine comes then (deeds.ts), and the table is there already.
 */
export const deedsOf = ({ deeds: words }: Words, up: string, escape: (words: string) => string) => `<section class="room-part deeds" id="deeds" aria-labelledby="deeds-title">
<img class="wood" src="${up}things/room/table.webp" width="1770" height="1180" alt="" loading="lazy">
<div class="intro">
<h2 id="deeds-title">${escape(words.title).replace("\n", "<br> ")}</h2>
<p class="lead">${escape(words.words)}</p>
</div>
<ul class="tray">
${deeds
  .map((name, place) => {
    // The first one is the largest.
    const size = place === 0 ? 640 : 480;
    return `<li><div data-thing="${name}">
<span class="thing-card"><span><img src="${up}things/cards/${name}.webp" width="${size}" height="${size}" alt="" loading="lazy"></span></span>${escape(words.names[name])}</div></li>`;
  })
  .join("\n")}
</ul>
</section>`;
