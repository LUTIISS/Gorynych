import { useEffect, useState } from "react";
import { search } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Found } from "@/api/types";
import { useSession } from "@/state/session";

/** The Mac is asked when the person has stopped typing for this long. */
const PAUSE = 250;
/** One letter is in every message. */
const SHORTEST = 2;

export interface Conversation {
  /** The last answer. While the next one is on its way it stays, and is no longer quite true. */
  found?: Found;
  looking: boolean;
  /** Too little has been typed to look for it. */
  tooShort: boolean;
  problem?: string;
  again(): void;
}

/** Looks for the words in what was said, in one chat or in all. An answer to earlier words never takes the place of a later one. */
export function useConversation(words: string, chatId?: string): Conversation {
  const wanted = words.trim();
  const enough = wanted.length >= SHORTEST;
  const [found, setFound] = useState<Found>();
  const [problem, setProblem] = useState<string>();
  const [looking, setLooking] = useState(enough);
  const [turn, setTurn] = useState(0);
  const lost = useSession((session) => session.lost);

  useEffect(() => {
    setProblem(undefined);
    setLooking(enough);
    if (!enough) {
      setFound(undefined);
      return;
    }
    const calledOff = new AbortController();
    const { signal } = calledOff;
    const timer = setTimeout(async () => {
      try {
        const answer = await search(wanted, signal, chatId);
        if (signal.aborted) return;
        setFound(answer);
      } catch (error) {
        if (signal.aborted) return;
        setFound(undefined);
        setProblem(problemText(error));
      }
      setLooking(false);
    }, PAUSE);
    return () => {
      clearTimeout(timer);
      calledOff.abort();
    };
  }, [wanted, enough, turn, chatId]);

  // The connection is back: what could not be asked without it is asked now.
  const failed = problem !== undefined;
  useEffect(() => {
    if (failed && !lost) setTurn((count) => count + 1);
    // Only when the connection changes: a refusal from the Mac must not turn into a loop.
  }, [lost]);

  return { found, looking, tooShort: wanted !== "" && !enough, problem, again: () => setTurn((count) => count + 1) };
}
