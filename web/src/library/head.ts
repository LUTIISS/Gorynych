/**
 * The head of a skill: between two lines of dashes it says what it is called and when an agent should take it. The words
 * for the agent come after it. The whole text is the only truth here: a part is read out of it and written back into it,
 * and nothing else in it moves, so that the history shows only what somebody has really changed.
 */

type Key = "name" | "description";

export interface Parts {
  /** Undefined when the head does not say it. */
  name?: string;
  description?: string;
  /** The lines between the dashes, as they are. Undefined when there is no head. */
  head?: string;
  /** Other things that the head says. */
  others: string[];
  body: string;
}

interface Cut {
  /** Up to the first line of the head. */
  before: string;
  lines: string[];
  /** From the closing dashes on, with the empty lines after them. */
  after: string;
  body: string;
}

const DASHES = /^---[ \t]*$/;

function cut(text: string): Cut | undefined {
  const lines = text.split("\n");
  if (!DASHES.test(lines[0]!.replace(/^﻿/, ""))) return undefined;
  const end = lines.findIndex((line, place) => place > 0 && DASHES.test(line));
  if (end === -1) return undefined;
  const rest = lines.slice(end + 1).join("\n");
  const gap = /^\n*/.exec(rest)![0];
  return {
    before: `${lines[0]}\n`,
    lines: lines.slice(1, end),
    after: `${lines[end]}${lines.length > end + 1 ? "\n" : ""}${gap}`,
    body: rest.slice(gap.length),
  };
}

const KEY = /^([^\s:#][^:]*?)\s*:(?:\s+(.*)|\s*)$/;

interface Entry {
  key: string;
  /** Its first line and the one after its last. */
  from: number;
  to: number;
}

/** Whatever is deeper belongs to the key above it, and so does an empty line inside of it. */
function entriesOf(lines: string[]): Entry[] {
  const entries: Entry[] = [];
  lines.forEach((line, place) => {
    const key = KEY.exec(line)?.[1];
    if (key) entries.push({ key, from: place, to: place + 1 });
    else if (/^\s/.test(line) && entries.length > 0) entries.at(-1)!.to = place + 1;
  });
  return entries;
}

/** A value as people write it: on the line itself, in quotes, or in the lines below. */
function valueOf(lines: string[]): string {
  const first = (KEY.exec(lines[0]!)?.[2] ?? "").trim();
  const below = lines.slice(1);
  if (/^[|>][-+\d]*$/.test(first)) {
    const depth = Math.min(...below.filter((line) => line.trim()).map((line) => /^\s*/.exec(line)![0].length));
    const inside = below.map((line) => line.slice(depth));
    const joined = first.startsWith("|") ? inside.join("\n") : inside.join("\n").replaceAll(/(?<!\n)\n(?!\n)/g, " ");
    return joined.replace(/\s+$/, "");
  }
  const whole = [first, ...below.map((line) => line.trim())].join(" ").trim();
  if (/^".*"$/s.test(whole) && whole.length > 1) {
    return whole.slice(1, -1).replaceAll(/\\(.)/g, (_all, sign: string) => (sign === "n" ? "\n" : sign === "t" ? "\t" : sign));
  }
  if (/^'.*'$/s.test(whole) && whole.length > 1) return whole.slice(1, -1).replaceAll("''", "'");
  return whole;
}

/** Without quotes these would be something else than a text, or the end of one. */
const IS_PLAIN = /^[\p{L}\p{N}][^:#"'\\\n]*(?<!\s)$/u;
const IS_NO_TEXT = /^(true|false|null|yes|no|on|off|[\d.,_e+-]+)$/i;

function lineOf(key: Key, value: string): string[] {
  if (value.includes("\n")) return [`${key}: |-`, ...value.split("\n").map((line) => (line ? `  ${line}` : ""))];
  const isPlain = IS_PLAIN.test(value) && !IS_NO_TEXT.test(value);
  return [`${key}: ${isPlain ? value : JSON.stringify(value)}`];
}

export function partsOf(text: string): Parts {
  const whole = cut(text);
  if (!whole) return { others: [], body: text };
  const entries = entriesOf(whole.lines);
  const read = (wanted: Key) => {
    const entry = entries.find(({ key }) => key === wanted);
    return entry && valueOf(whole.lines.slice(entry.from, entry.to));
  };
  return {
    name: read("name"),
    description: read("description"),
    head: whole.lines.join("\n"),
    others: entries.map(({ key }) => key).filter((key) => key !== "name" && key !== "description"),
    body: whole.body,
  };
}

/** The lines that say it, as they are. */
function linesAbout(text: string, key: Key): string[] {
  const lines = cut(text)?.lines ?? [];
  const entry = entriesOf(lines).find((one) => one.key === key);
  return entry ? lines.slice(entry.from, entry.to) : [];
}

/**
 * Says it in the head. One that has said nothing about it yet, or has no head at all, gets a line of its own. Whatever is
 * the same as in the `original` is written as it was there: words that were typed and taken back leave no trace.
 */
export function withValue(text: string, key: Key, value: string, original = text): string {
  const known = linesAbout(original, key);
  const said = value === (known.length > 0 ? valueOf(known) : "") ? known : lineOf(key, value);
  const whole = cut(text);
  if (!whole) return said.length > 0 ? `---\n${said.join("\n")}\n---\n\n${text}` : text;
  const { before, lines, after, body } = whole;
  const entries = entriesOf(lines);
  const entry = entries.find((one) => one.key === key);
  // The description stands after the name.
  const place = entry?.from ?? (key === "name" ? 0 : (entries.find((one) => one.key === "name")?.to ?? 0));
  const next = [...lines.slice(0, place), ...said, ...lines.slice(entry?.to ?? place)];
  // The head was there only for these words.
  if (next.length === 0 && !cut(original)) return `${after.replace(/^.*\n\n?/, "")}${body}`;
  return `${before}${next.map((line) => `${line}\n`).join("")}${after}${body}`;
}

export function withBody(text: string, body: string): string {
  const whole = cut(text);
  return whole ? `${text.slice(0, text.length - whole.body.length)}${body}` : body;
}

/** The lines between the dashes, all of them at once. */
export function withHead(text: string, head: string): string {
  const whole = cut(text);
  if (!whole) return text;
  return `${whole.before}${head}${head ? "\n" : ""}${whole.after}${whole.body}`;
}
