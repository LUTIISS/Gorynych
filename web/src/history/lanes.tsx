import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { TOUCH, useMedia } from "@/lib/hooks";
import { pathOf, railsOf, type Row, TRUNK } from "./graph";

/** The main branch has the colour of the app, and the others take turns. */
const side = ["--stand-purple", "--stand-orange", "--stand-green", "--stand-pink", "--stand-blue", "--stand-yellow"];

export const colorOf = (color: number) => `var(${color === TRUNK ? "--primary" : side[(color - 1) % side.length]})`;

/** In pixels, as everything that is drawn. */
const STEP = 14;
const EDGE = 9;
const THICK = 1.75;

export interface Frame {
  columns: number;
  /** Those further to the right lie on one another, or a busy project would leave no room for words. */
  most: number;
  /** Of the part of a row in which the dot stands. The lines go on below it as far as the row does. */
  height: number;
}

/** As high as one line of words with the room around it, and under a finger as high as that. */
export const useHeight = (fine = 36) => (useMedia(TOUCH) ? 44 : fine);

const placeIn = ({ most }: Frame) => (column: number) => EDGE + Math.min(column, most - 1) * STEP;
const widthIn = (frame: Frame) => placeIn(frame)(frame.columns - 1) + EDGE;

interface LanesProps {
  row: Row<unknown>;
  frame: Frame;
  /** It is in no commit yet. */
  isLoose?: boolean;
  isMerge?: boolean;
  /** The folder of the project stands at it. */
  isHere?: boolean;
}

/** What is not there yet is not a whole line either. */
const DOTTED = "1.5 3.5";

/** The dot of a row, and all lines that come to it, leave it or go by. Those who listen hear the names of the branches instead. */
export function Lanes({ row, frame, isLoose = false, isMerge = false, isHere = false }: LanesProps) {
  const { height } = frame;
  const x = placeIn(frame);
  const color = colorOf(row.color);
  const at = { cx: x(row.column), cy: height / 2 };
  return (
    <Drawing frame={frame}>
      {row.threads.map((thread, place) => (
        <path key={place} d={pathOf(thread, height, x)} stroke={colorOf(thread.color)} strokeDasharray={isLoose && thread.kind === "out" ? DOTTED : undefined} />
      ))}
      <Rails row={row} frame={frame} from={height} loose={isLoose ? row.column : undefined} />
      {isLoose ? (
        <circle {...at} r={3.75} stroke={color} className="fill-background" />
      ) : (
        <circle {...at} r={isMerge ? 3 : 4.25} fill={color} />
      )}
      {isHere ? <circle {...at} r={7.5} stroke={color} strokeWidth={1.25} opacity={0.5} /> : null}
    </Drawing>
  );
}

/** As high as the row beside it. */
function Drawing({ frame, className, children }: { frame: Frame; className?: string; children: ReactNode }) {
  return (
    <span aria-hidden="true" className={cn("relative shrink-0 self-stretch", className)} style={{ width: widthIn(frame) }}>
      <svg fill="none" strokeWidth={THICK} strokeLinecap="butt" className="absolute inset-0 size-full">
        {children}
      </svg>
    </span>
  );
}

interface RailsProps {
  /** The one above. */
  row: Row<unknown>;
  frame: Frame;
  /** How far below the upper edge they begin. */
  from?: number;
  /** The column of what is in no commit yet. */
  loose?: number;
}

/** The lines below the dot of a row, down to wherever it ends. */
function Rails({ row, frame, from = 0, loose }: RailsProps) {
  const x = placeIn(frame);
  return railsOf(row).map(({ column, color }) => (
    <line key={column} x1={x(column)} x2={x(column)} y1={from} y2="100%" stroke={colorOf(color)} strokeDasharray={column === loose ? DOTTED : undefined} />
  ));
}

/** Beside something that stands between two rows. */
export function Between({ row, frame, fades = false }: { row?: Row<unknown>; frame: Frame; fades?: boolean }) {
  return (
    <Drawing frame={frame} className={fades ? "fade-below" : undefined}>
      {row ? <Rails row={row} frame={frame} /> : null}
    </Drawing>
  );
}
