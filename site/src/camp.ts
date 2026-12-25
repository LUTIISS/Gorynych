import { flame, MOUTH } from "./fire.ts";
import type { Layout } from "./layout.ts";
import { draw, type Neck, SERIOUS, type Three } from "./necks.ts";
import { campAt, SLEEP, three } from "./stands.ts";

/**
 * The camp at the end of the page, as the build writes it down: a fire, sparks, and the three asleep. For those who want no
 * motion it stays like that. In the film the sleepers are alive instead (dragon.ts).
 */

const COLORS = ["var(--claude)", "var(--codex)", "var(--antigravity)"];
/** So long are the necks, in parts, and so high is the picture. The rest is behind the edge of the browser. */
const [LONG, HIGH] = [330, 60];
/** Drawn small, a line needs fewer points. */
const PART = 0.5;

const sleepers = () => {
  const layout = { width: LONG * PART, camp: { x: 0, part: PART }, ground: 0 } as Layout;
  const necks = campAt(layout).map(
    ({ root, reach, row }, bar): Neck => ({
      root,
      at: root - reach,
      row,
      sunk: 0,
      bow: 0,
      lid: SLEEP.lid[bar] ?? SERIOUS,
      tilt: SLEEP.tilt[bar],
      sag: SLEEP.sag[bar],
      mouth: bar === SLEEP.onItsBack ? 0.6 : 0,
      upright: bar === SLEEP.onItsBack ? -1 : 1,
    }),
  ) as Three<Neck>;
  const none = three(() => 0);
  const shapes = draw({ necks, part: PART, floor: 99, depth: 99, border: 0, turns: 0, twist: [0, 0], hold: 1, swings: none });
  return shapes.map(({ neck, way }) => `<path d="${way}" fill="${COLORS[neck]}" stroke="var(--ground)" paint-order="stroke"/>`);
};

/** A tongue of the fire that burns upwards from a place on the ground. */
const tongue = (x: number, long: number, wide: number, beat: number) => {
  const ways = flame((ahead, down) => [x + down - MOUTH[1], MOUTH[0] - ahead - 3], long, wide, 0, beat);
  return `<g>${ways.map((way, place) => `<path d="${way}" fill="var(--${place ? "heat" : "fire"})"/>`).join("")}</g>`;
};

/** Sparks go up the whole screen, each at its own pace. The numbers look thrown, but they are the same for everybody. */
const sparks = Array.from({ length: 12 }, (_, place) => {
  const thrown = (salt: number) => (Math.abs(Math.sin((place + 1) * 12.9898 + salt * 78.233)) * 43758.5453) % 1;
  const [size, from, sway, time] = [1 + thrown(1) * 1.2, thrown(2) * 18 - 9, thrown(3) * 34 - 12, 9 + thrown(4) * 9];
  const style = {
    "--size": size.toFixed(2),
    "--from": from.toFixed(1),
    "--sway": `${sway.toFixed(1)}vw`,
    "--time": `${time.toFixed(1)}s`,
    "--late": `${(-time * ((place + thrown(5)) / 12)).toFixed(1)}s`,
    "--rest": (0.08 + place / 13).toFixed(2),
  };
  return `<i style="${Object.entries(style).map(([name, value]) => `${name}:${value}`).join(";")}"></i>`;
});

/** Somebody was going to have a sweet, and has fallen asleep over it. It is brown on the side of the fire. */
const forgotten = `<g class="treat"><path d="M-19.4 1-10.4-22.6" stroke="var(--twig)" stroke-width="1.1" stroke-linecap="round"/>
<path d="M-12.9-22.3-9.7-30.7a1.7 1.7 0 0 1 2.2-1l3.4 1.3a1.7 1.7 0 0 1 1 2.2L-6.3-19.8a1.7 1.7 0 0 1-2.2 1l-3.4-1.3a1.7 1.7 0 0 1-1-2.2z" fill="var(--sweet)"/>
<path d="M-6.3-19.8a1.7 1.7 0 0 1-2.2 1l-3.4-1.3a1.7 1.7 0 0 1-1-2.2l.9-2.4 7 2.7z" fill="var(--toast)"/></g>`;

export const camp = () => `<div class="camp" aria-hidden="true">
<b class="glow"></b>
${sparks.join("")}
<svg class="hearth" viewBox="-20 -36 40 38">
${tongue(-7, 17, 5, 0.02)}${tongue(7.5, 14, 4.4, 0.09)}${tongue(0, 27, 7.6, 0.05)}
<path d="M-15-.6 13-5.4M15-.6-13-5.4" stroke="var(--log)" stroke-width="4.2" stroke-linecap="round"/>
${forgotten}
</svg>
<svg class="asleep" viewBox="0 -${HIGH * PART} ${LONG * PART} ${HIGH * PART}">${sleepers().join("")}</svg>
<svg class="lair"></svg>
</div>`;
