import { type AskDone, laneItems, type LaneItem, type Thread } from "./rounds";

type Part = Thread["parts"][number];

/** Which parts of a chat are drawn, by the number of the event each begins with. Endless sides grow with the chat. */
export interface Range {
  from: number;
  to: number;
}

export const EVERYTHING: Range = { from: Number.NEGATIVE_INFINITY, to: Number.POSITIVE_INFINITY };

/** The number of the event a part begins with. */
export function startOf(part: Part): number {
  if (part.type === "remark") return part.event.seq;
  return part.question?.seq ?? Math.min(...part.lanes.flatMap(({ events }) => events.map(({ seq }) => seq)));
}

/** Drawing takes time for every event, so parts are counted by how much is in them. */
const weightOf = (part: Part) =>
  part.type === "remark" ? 1 : 1 + part.lanes.reduce((sum, { events }) => sum + events.length, 0);

const holds = (part: Part, seq: number) =>
  part.type === "remark"
    ? part.event.seq === seq
    : part.question?.seq === seq || part.lanes.some(({ events }) => events.some((event) => event.seq === seq));

export const partWith = (parts: Part[], seq: number) => parts.find((part) => holds(part, seq));

/** The part with an event. An event that is not shown by itself, like the answer to an ask, is near the one before it. */
function placeOf(parts: Part[], seq: number): number {
  const exact = parts.findIndex((part) => holds(part, seq));
  if (exact !== -1) return exact;
  return Math.max(0, parts.findLastIndex((part) => startOf(part) <= seq));
}

/** Goes from a part in one direction until enough is counted, and returns the part it has stopped at. */
function reach(parts: Part[], place: number, step: 1 | -1, weight: number): number {
  let [at, sum] = [place, 0];
  while (parts[at + step] && sum < weight) {
    at += step;
    sum += weightOf(parts[at]!);
  }
  return at;
}

/** `hasEnd`: the last of them is the last of the chat. A passage from far up ends where something is missing, and nothing grows there. */
function rangeOf(parts: Part[], first: number, last: number, hasEnd = true): Range {
  return {
    from: first <= 0 ? EVERYTHING.from : startOf(parts[first]!),
    to: hasEnd && last >= parts.length - 1 ? EVERYTHING.to : startOf(parts[last]!),
  };
}

/** The part with an event and about so much on both sides of it. */
export function rangeAround(parts: Part[], seq: number, weight: number, hasEnd = true): Range {
  const place = placeOf(parts, seq);
  return rangeOf(parts, reach(parts, place, -1, weight), reach(parts, place, 1, weight), hasEnd);
}

/** The end of the chat, with about so much before it. */
export function rangeOfEnd(parts: Part[], weight: number): Range {
  return rangeOf(parts, reach(parts, parts.length, -1, weight), parts.length - 1);
}

/** The same parts and more on one side. */
export function widen(parts: Part[], range: Range, side: "from" | "to", weight: number, hasEnd = true): Range {
  const drawn = parts.flatMap((part, place) => (isIn(part, range) ? [place] : []));
  const [first = 0, last = 0] = [drawn[0], drawn.at(-1)];
  return side === "from"
    ? { ...range, from: rangeOf(parts, reach(parts, first, -1, weight), last).from }
    : { ...range, to: rangeOf(parts, first, reach(parts, last, 1, weight), hasEnd).to };
}

export function isIn(part: Part, { from, to }: Range): boolean {
  const start = startOf(part);
  return start >= from && start <= to;
}

/** The name under which a piece of the chat can be found on the page. */
export const nameOf = (item: LaneItem) => (item.type === "actions" ? item.key : `event-${item.event.seq}`);

/** The number of the event that a piece begins with, from its name. */
export const seqOf = (name: string) => Number(name.slice(name.lastIndexOf("-") + 1));

/** Where to go for an event: the piece that shows it, or the message of the round it belongs to. */
export function pieceWith(parts: Part[], seq: number, answers: ReadonlyMap<string, AskDone>): string | undefined {
  const part = parts[placeOf(parts, seq)];
  if (!part) return undefined;
  if (part.type === "remark" || part.question?.seq === seq) return part.key;
  for (const { events } of part.lanes) {
    if (!events.some((event) => event.seq === seq)) continue;
    const item = laneItems(events, answers, true).find((one) =>
      one.type === "actions"
        ? [...one.tools, ...one.allowed].some((event) => event.seq === seq)
        : one.event.seq === seq,
    );
    if (item) return nameOf(item);
  }
  return part.question ? part.key : undefined;
}
