import { type Measure, backOf } from "./back";
import { laid, PEARLS } from "./biscuit";
import { type DeedId, deedIds } from "./deeds";
import { pictures, SUGAR } from "./pictures";
import { PRESSED } from "./thing/photos";
import type { Recipe } from "./thing/thing";
import type { Told } from "./words";

/** In centimetres. What lies higher is poured thicker. */
const THICK = [0.085, 0.115, 0.125] as const;

/** Everything an oven has to know: the picture as pours of icing, and the words for the back. */
export function recipeOf(id: DeedId, told: Told): Recipe {
  const poured = laid(pictures[id]).map(({ d, matrix, color, isPale, high }) => ({ d, matrix, color, thick: THICK[high], ...(isPale && { isPale }) }));
  return {
    front: [{ d: PEARLS, color: SUGAR, thick: 0.11 }, ...poured],
    back: backOf(told, measure(), font),
    sixteenths: deedIds.indexOf(id) * 5 + 3,
  };
}

const font = (size: number, weight: number) => `${weight} ${size}px "${PRESSED}", ui-serif, Georgia, serif`;

function measure(): Measure {
  const pen = document.createElement("canvas").getContext("2d")!;
  return (letters, size, weight) => {
    pen.font = font(size, weight);
    return pen.measureText(letters).width;
  };
}
