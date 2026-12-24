import type { Cursor } from "./cursor";
import { jumpTo } from "./rows";

export interface Press {
  key: string;
  /** The place on the keyboard. */
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

/** Letters that follow each other closer than this are one word. */
const WORD = 800;

/** The keys of the Finder: arrows walk, letters jump to a name. Tells whether the key had a meaning here. */
export function createKeys(now: () => number = Date.now) {
  const nothing = { letters: "", latin: "", at: Number.NEGATIVE_INFINITY };
  let typed = nothing;

  const jump = ({ key, code }: Press, { rows, at, to }: Cursor): boolean => {
    const time = now();
    const before = time - typed.at < WORD ? typed : nothing;
    // A space is a letter only in the middle of a name.
    if (key === " " && before === nothing) return false;
    // With the Russian layout on, the keys still have Latin letters on them, and so have most of the folders.
    const latin = /^Key[A-Z]$/.test(code) ? code.slice(3) : key;
    typed = { letters: before.letters + key, latin: before.latin + latin, at: time };
    const names = rows.map(({ name }) => name);
    const found = [typed.letters, typed.latin].map((word) => jumpTo(names, at, word)).find((place) => place !== -1);
    if (found !== undefined) to(rows[found]!.path);
    return true;
  };

  return (press: Press, cursor: Cursor): boolean => {
    if (press.altKey || press.ctrlKey) return false;
    if (!press.metaKey && [...press.key].length === 1) return jump(press, cursor);
    if (!walk(press, cursor)) return false;
    // Whoever has gone on begins a new word.
    typed = nothing;
    return true;
  };
}

function walk({ key, metaKey }: Press, cursor: Cursor): boolean {
  const { rows, at } = cursor;
  const step = (place: number) => {
    const next = rows[Math.min(Math.max(place, 0), rows.length - 1)];
    if (next) cursor.to(next.path);
  };
  if (metaKey && key !== "ArrowUp" && key !== "ArrowDown") return false;
  switch (key) {
    case "ArrowDown":
      if (metaKey) cursor.into();
      else step(at + 1);
      return true;
    case "ArrowUp":
      if (metaKey) cursor.up();
      else step(at === -1 ? rows.length - 1 : at - 1);
      return true;
    case "ArrowRight":
      cursor.into();
      return true;
    case "ArrowLeft":
      cursor.out();
      return true;
    case "Home":
      step(0);
      return true;
    case "End":
      step(rows.length - 1);
      return true;
    default:
      return false;
  }
}
