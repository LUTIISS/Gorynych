import type { Hero } from "../kit";
import type { Companion } from "../mood";
import { hero as bear } from "./bear";
import { hero as cat } from "./cat";
import { hero as frog } from "./frog";
import { hero as frost } from "./frost";
import { hero as hut } from "./hut";
import { hero as ilya } from "./ilya";
import { hero as maiden } from "./maiden";
import { hero as svyatoslav } from "./svyatoslav";
import { hero as wolf } from "./wolf";

/**
 * Everybody but Gorynych, whose heads are the programs: he is in ../figure.tsx. One more is a file here, a line in this list and one in
 * `companions`, and a name in both languages. ./heroes.test.ts looks at all of them.
 */
export const heroes: Record<Exclude<Companion, "gorynych">, Hero> = {
  ilya,
  svyatoslav,
  hut,
  frog,
  cat,
  wolf,
  bear,
  frost,
  maiden,
};
