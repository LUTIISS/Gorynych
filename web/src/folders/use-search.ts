import { type AriaAttributes, type KeyboardEvent, useId, useState } from "react";
import type { Folder } from "./rows";
import { type Found, useFound } from "./use-found";

export interface Search {
  words: string;
  type(words: string): void;
  /** There is something to look for, so what is found takes the place of the folders. */
  isOn: boolean;
  found: Found;
  results: Folder[];
  /** The one that Enter takes. */
  hit: Folder | undefined;
  pick(path: string): void;
  /** Up and down in what was found. Tells whether the key had a meaning. */
  lead(event: KeyboardEvent): boolean;
  /** Tells those who listen that the field leads the list. */
  field: AriaAttributes & { role: "combobox" };
  listId: string;
}

export const idOfFound = (listId: string, at: number) => `${listId}-${at}`;

/** The words, what they have found, and which of it is chosen. The focus stays in the field all the time. */
export function useSearch(): Search {
  const listId = useId();
  const [words, setWords] = useState("");
  const [picked, setPicked] = useState<string>();
  const found = useFound(words);
  const isOn = words.trim() !== "";
  const results = (isOn && found.folders) || [];
  // By its path: when more of them come, the choice stays on the same folder.
  const at = Math.max(0, results.findIndex(({ path }) => path === picked));
  const hit = results[at];
  return {
    words,
    type(next) {
      setWords(next);
      setPicked(undefined);
    },
    isOn,
    found,
    results,
    hit,
    pick: setPicked,
    lead({ key }) {
      if (!isOn || (key !== "ArrowDown" && key !== "ArrowUp")) return false;
      const next = at + (key === "ArrowDown" ? 1 : -1);
      setPicked(results.at(next % results.length)?.path);
      return true;
    },
    field: {
      role: "combobox",
      "aria-autocomplete": "list",
      "aria-expanded": results.length > 0,
      "aria-controls": listId,
      "aria-activedescendant": hit && idOfFound(listId, at),
    },
    listId,
  };
}
