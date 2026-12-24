import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";

/** So many letters of the end are always seen: the kind of the file, and what tells it from the one of yesterday. */
const END = 11;
/** And a few more, when the word that they begin with is whole then. */
const MORE = 5;

/** A name that does not fit loses its middle, because names of files are told apart by their ends. */
export function MiddleName({ name, className }: { name: string; className?: string }) {
  const whole = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(name);
  useLayoutEffect(() => {
    const element = whole.current!;
    const measure = () => setSeen(shorten(name, element));
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [name]);
  return (
    <span className={cn("relative block min-w-0 overflow-hidden whitespace-pre", className)}>
      {/* It takes the room that the name would like to have, and is what a screen reader says */}
      <span ref={whole} className="block overflow-hidden opacity-0">
        {name}
        <span aria-hidden="true" className="absolute inset-y-0 start-0">
          …
        </span>
      </span>
      <span aria-hidden="true" className="absolute inset-y-0 start-0">
        {seen}
      </span>
    </span>
  );
}

function shorten(name: string, element: HTMLElement): string {
  const letters = element.firstChild!;
  const width = (from: number, to: number) => {
    const range = document.createRange();
    range.setStart(letters, from);
    range.setEnd(letters, to);
    return range.getBoundingClientRect().width;
  };
  const room = element.clientWidth;
  if (width(0, name.length) <= room + 1) return name;
  // Never in the middle of a letter that takes two places, as an emoji does.
  const all = [...name];
  const places = all.reduce((known, letter) => [...known, known.at(-1)! + letter.length], [0]);
  const isInWord = (at: number) => /[\p{L}\p{N}]/u.test(all[at - 1] ?? "") && /[\p{L}\p{N}]/u.test(all[at] ?? "");
  const usual = Math.max(0, all.length - END);
  const more = Array.from({ length: MORE + 1 }, (_, by) => usual - by).find((at) => at >= 0 && !isInWord(at));
  const end = places[more ?? usual]!;
  const left = room - width(end, name.length) - element.lastElementChild!.getBoundingClientRect().width;
  const start = places.findLast((place) => place <= end && width(0, place) <= left) ?? 0;
  return `${name.slice(0, start).trimEnd()}…${name.slice(end)}`;
}
