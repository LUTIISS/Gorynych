import { useEffect, useRef, useState } from "react";
import { type PlaceBefore, readFilesBefore } from "@/api/calls";
import { problemText } from "@/api/request";
import type { FilesBefore, FilesWish } from "@/api/types";
import { useWhileSeen } from "@/lib/hooks";
import { useData } from "@/state/data";
import { type Choice, wishOf } from "./before";

/** Somebody may change a file in another window meanwhile. The Mac compares once more before anything goes back. */
const OFTEN = 10_000;

/** Nobody wants to have anything kept. */
const OFF: FilesBefore = { no: "off", files: [] };

interface Found {
  of: string;
  list?: FilesBefore;
  problem?: string;
}

export interface FilesOfPlace {
  /** Missing until the Mac has answered. */
  list?: FilesBefore;
  problem?: string;
  again(): void;
  choice: Choice;
  choose(next: Choice): void;
  /** What goes back with the next press. */
  wish?: FilesWish;
}

/**
 * What files can go back to how they were at a place of a chat, as long as somebody looks at it. Without a place nobody is asked.
 * `isSeen`: what goes away keeps what it has shown, and does not ask any more.
 */
export function useFilesBefore(
  chatId: string,
  place: PlaceBefore | undefined,
  choice: Choice,
  choose: (next: Choice) => void,
  isSeen = true,
): FilesOfPlace {
  const key = place && JSON.stringify([chatId, place.seq, place.way]);
  const [found, setFound] = useState<Found>();
  const asked = useRef<{ of: string; stop: AbortController }>(undefined);
  // Whoever is at work changes more of them.
  const last = useData(({ history }) =>
    history[chatId]?.events.findLast(({ body }) => body.kind === "tool" || body.kind === "turn" || body.kind === "returned")?.seq,
  );

  const ask = () => {
    if (!place || key === undefined || !isSeen) return;
    // One at a time: in a large folder the answer takes seconds.
    if (asked.current?.of === key) return;
    asked.current?.stop.abort();
    const mine = { of: key, stop: new AbortController() };
    asked.current = mine;
    const isOver = () => asked.current !== mine;
    const tell = (next: Omit<Found, "of">) => {
      if (isOver()) return;
      asked.current = undefined;
      setFound((before) => (next.problem !== undefined && before?.of === key && before.list ? before : { of: key, ...next }));
    };
    readFilesBefore(chatId, place, mine.stop.signal).then(
      (list) => tell({ list }),
      (error: unknown) => tell({ problem: problemText(error) }),
    );
  };
  useWhileSeen(ask, OFTEN, `${key} ${last} ${isSeen}`);
  useEffect(
    () => () => {
      const { stop } = asked.current ?? {};
      asked.current = undefined;
      stop?.abort();
    },
    [],
  );

  const { list, problem }: Partial<Found> = key === undefined ? { list: OFF } : found && found.of === key ? found : {};
  /** Whatever is on its way was asked before something has changed. The list stays until the new one is there. */
  const again = () => {
    asked.current?.stop.abort();
    asked.current = undefined;
    setFound((before) => (before?.list ? before : undefined));
    ask();
  };
  return { list, problem, again, choice, choose, wish: wishOf(list, choice) };
}
