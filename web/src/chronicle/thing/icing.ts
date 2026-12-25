/** So many steps of red, green and blue the film has (gl.ts). */
export const STEPS = 33;

type Color = [number, number, number];
/** What falls on sugar that is held to the eye: the window, a little of it from behind, and the room. */
const LIGHT: Color = [1.7338, 1.5652, 1.3277];
/** And what always shines on it. */
const GLOSS = 0.012;

/** From light to a colour of the film, between its steps as well. */
function developed(light: Color, film: Uint8Array): Color {
  const place = light.map((one) => Math.min(STEPS - 1.001, Math.max(0, ((Math.log2(Math.max(one, 1e-6)) + 10) / 16.5) * (STEPS - 1))));
  const low = place.map(Math.floor) as Color;
  const part = place.map((one, axis) => one - low[axis]!);
  const color: Color = [0, 0, 0];
  for (let corner = 0; corner < 8; corner++) {
    const side = [corner & 1, (corner >> 1) & 1, corner >> 2];
    const weight = side.reduce((all, isFar, axis) => all * (isFar ? part[axis]! : 1 - part[axis]!), 1);
    const [red, green, blue] = side.map((isFar, axis) => low[axis]! + isFar) as Color;
    const at = ((blue * STEPS + green) * STEPS + red) * 4;
    for (const channel of [0, 1, 2] as const) color[channel] += weight * film[at + channel]!;
  }
  return color;
}

/**
 * With what the sugar has to be coloured so that it looks like the drawing once it lies in the light of the room and is photographed. Tried until it fits:
 * the film mixes the colours, so there is no way back through it. What no sugar can be, as bright as that, is made a little darker and keeps its colour.
 */
export function coloring(film: Uint8Array): (color: string) => Color {
  const known = new Map<string, Color>();
  const search = (color: string): Color => {
    const wanted = [1, 3, 5].map((from) => parseInt(color.slice(from, from + 2), 16)) as Color;
    for (let dim = 1; ; dim -= 0.03) {
      const { sugar, off } = fitting(wanted.map((one) => one * dim) as Color, film);
      if (off < 5 || dim < 0.62) return sugar.map((one) => one ** (1 / 2.2)) as Color;
    }
  };
  return (color) => {
    const sugar = known.get(color) ?? search(color);
    known.set(color, sugar);
    return sugar;
  };
}

function fitting(wanted: Color, film: Uint8Array): { sugar: Color; off: number } {
  const miss = (sugar: Color) => {
    const seen = developed(sugar.map((one, channel) => one * LIGHT[channel]! + GLOSS) as Color, film);
    return seen.reduce((sum, one, channel) => sum + (one - wanted[channel]!) ** 2, 0);
  };
  let sugar = wanted.map((one, channel) => Math.min(0.9, ((one / 255) ** 2.2 / LIGHT[channel]!) * 1.2)) as Color;
  let least = miss(sugar);
  for (let step = 0.6; step > 0.002; ) {
    let isBetter = false;
    for (const channel of [0, 1, 2] as const) {
      for (const way of [1 + step, 1 / (1 + step)]) {
        const next = sugar.map((one, place) => (place === channel ? Math.min(0.92, Math.max(0.0015, one * way)) : one)) as Color;
        const now = miss(next);
        if (now < least) [sugar, least, isBetter] = [next, now, true];
      }
    }
    if (!isBetter) step *= 0.6;
  }
  return { sugar, off: Math.sqrt(least) };
}
