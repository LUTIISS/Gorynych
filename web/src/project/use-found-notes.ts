import { useEffect, useState } from "react";
import { readNotes } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Note } from "@/api/types";

/** Nobody types slower than this in the middle of a word. */
const PAUSE = 200;

interface Found {
  /** The words these are about. */
  words: string;
  notes: Note[];
  problem?: string;
}

/** Notes with all these words. The last ones stay until the next have come, so that nothing blinks between two letters. */
export function useFoundNotes(projectId: string, asked: string) {
  const words = asked.trim();
  const [found, setFound] = useState<Found>();
  useEffect(() => {
    if (!words) return setFound(undefined);
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const notes = await readNotes(projectId, words, stop.signal);
        if (!stop.signal.aborted) setFound({ words, notes });
      } catch (error) {
        if (!stop.signal.aborted) setFound({ words, notes: [], problem: problemText(error) });
      }
    }, PAUSE);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [projectId, words]);
  return { found, isLooking: words !== "" && found?.words !== words };
}
