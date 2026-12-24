import { cloud, MOUTH, soot } from "./fire.ts";
import { draw, type Neck, type Three, WIDE } from "./necks.ts";

/**
 * Where there is no page: one of them has smoke at its mouth and looks away, and the other two look at it. A still picture
 * from the build, because this page has no script.
 */

const COLORS = ["var(--claude)", "var(--codex)", "var(--antigravity)"];
/** Measured in parts, from the lower edge of the browser, which they come out of. */
const [WIDTH, HEIGHT] = [130, 76];

const neck = (root: number, reach: number, high: number, face: Partial<Neck>): Neck => ({
  root,
  at: root + reach,
  row: HEIGHT - high,
  sunk: 0,
  bow: 0,
  lid: 0.05,
  ...face,
});

export const culprit = (words: string) => {
  const necks: Three<Neck> = [
    neck(8, 23, 30, { tilt: -0.24, eye: [1.4, -0.5] }),
    neck(86, 22, 57, { tilt: -0.08, eye: [0.9, -0.9], lid: WIDE }),
    neck(47, 23, 39, { tilt: -0.3, eye: [1.5, -0.5], lid: -0.1 }),
  ];
  const shapes = draw({
    necks,
    part: 1,
    floor: HEIGHT + 9,
    depth: 0,
    border: 0,
    turns: 0,
    twist: [0, 0],
    hold: 1,
    swings: [0, 0, 0],
  });
  const head = shapes.find((shape) => shape.neck === 1)!.head!;
  const [x, y] = head(MOUTH[0] + 7.5, MOUTH[1] - 1);
  return `<svg class="culprit" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${words}">
${shapes.map(({ neck, way }) => `<path d="${way}" fill="${COLORS[neck]}"/>`).join("\n")}
<path d="${soot(head)}" fill="var(--soot)"/>
<path class="puff" d="${cloud([x, y], 3.6)}" fill="var(--smoke)"/>
</svg>`;
};
