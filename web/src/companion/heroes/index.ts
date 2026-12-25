import type { Hero } from "../kit";
import type { Companion } from "../mood";
import { hero as bear } from "./bear";
import { hero as bun } from "./bun";
import { hero as cat } from "./cat";
import { hero as emelya } from "./emelya";
import { hero as firebird } from "./firebird";
import { hero as fish } from "./fish";
import { hero as frog } from "./frog";
import { hero as frost } from "./frost";
import { hero as hut } from "./hut";
import { hero as ilya } from "./ilya";
import { hero as koschei } from "./koschei";
import { hero as maiden } from "./maiden";
import { hero as sack } from "./sack";
import { hero as svyatoslav } from "./svyatoslav";
import { hero as wolf } from "./wolf";
import { hero as yaga } from "./yaga";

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
  bun,
  fish,
  emelya,
  sack,
  koschei,
  yaga,
  firebird,
  frost,
  maiden,
};
