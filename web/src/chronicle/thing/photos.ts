import type { Dough } from "./oven";
import back from "./photos/back.webp";
import backRelief from "./photos/back-relief.webp";
import colors from "./photos/colors.webp";
import front from "./photos/dough.webp";
import height from "./photos/dough-height.webp";
import frontRelief from "./photos/dough-relief.webp";
import letters from "./photos/podkova.woff2";
import room from "./photos/room.webp";
import table from "./photos/table.webp";
import shade from "./photos/table-in-shade.webp";

/**
 * What the thing is made of. Dough without any picture on it, both sides, with its relief and its height. The table in the light of the window and without
 * it. The room, small and as the square root of its light. And the colours of the film: one step of light to one colour, as a cube.
 */
export interface Photos {
  dough: Dough;
  table: HTMLImageElement;
  shade: HTMLImageElement;
  room: HTMLImageElement;
  colors: HTMLImageElement;
}

async function load(address: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = address;
  await image.decode();
  return image;
}

/** The letters that are pressed into the back. They are drawn, so nothing in the styles of the page knows them. */
export const PRESSED = "Podkova pressed";

async function loadLetters() {
  const face = new FontFace(PRESSED, `url("${letters}")`, { weight: "500 700" });
  document.fonts.add(await face.load());
}

/** Once, when somebody has opened the chronicle: together they are as large as one photograph. */
export async function loadPhotos(): Promise<Photos> {
  const names = { front, frontRelief, height, back, backRelief, table, shade, room, colors };
  const [all] = await Promise.all([
    Promise.all(Object.entries(names).map(async ([name, address]) => [name, await load(address)] as const)),
    // Without them the letters of the Mac are pressed in, and everything else is as it was.
    loadLetters().catch(() => {}),
  ]);
  const by = Object.fromEntries(all) as Record<keyof typeof names, HTMLImageElement>;
  const { table: lit, shade: dark, room: around, colors: film, ...dough } = by;
  return { dough, table: lit, shade: dark, room: around, colors: film };
}
