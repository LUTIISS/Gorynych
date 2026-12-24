import { useEffect, useMemo, useState } from "react";
import { findFolders } from "@/api/calls";
import { problemText } from "@/api/request";
import { matches } from "@/lib/words";
import { useSession } from "@/state/session";
import { type Folder, foldersOf } from "./rows";

/** The Mac is asked when the person has stopped typing for this long. */
const PAUSE = 200;
/** The Mac gives no more than this at once. */
const MOST = 40;

export interface Found {
  /** Those that fit the words in the field at this very moment, also while the Mac looks for more. */
  folders?: Folder[];
  /** There may be more of them than the Mac has given. */
  isFull: boolean;
  looking: boolean;
  problem?: string;
  again(): void;
}

/** Looks for folders by their names. An answer to earlier words never takes the place of a later one. */
export function useFound(words: string): Found {
  const wanted = words.trim();
  const [answer, setAnswer] = useState<Folder[]>();
  const [problem, setProblem] = useState<string>();
  const [asked, setAsked] = useState<string>();
  const [turn, setTurn] = useState(0);
  const lost = useSession((session) => session.lost);

  useEffect(() => {
    setProblem(undefined);
    setAsked(undefined);
    if (wanted === "") {
      setAnswer(undefined);
      return;
    }
    const calledOff = new AbortController();
    const { signal } = calledOff;
    const timer = setTimeout(async () => {
      try {
        const list = await findFolders(wanted, signal);
        if (signal.aborted) return;
        setAnswer(foldersOf(list));
      } catch (error) {
        if (signal.aborted) return;
        setAnswer(undefined);
        setProblem(problemText(error));
      }
      setAsked(wanted);
    }, PAUSE);
    return () => {
      clearTimeout(timer);
      calledOff.abort();
    };
  }, [wanted, turn]);

  // The connection is back: what could not be asked without it is asked now.
  const failed = problem !== undefined;
  useEffect(() => {
    if (failed && !lost) setTurn((count) => count + 1);
    // Only when the connection changes: a refusal from the Mac must not turn into a loop.
  }, [lost]);

  const folders = useMemo(() => answer?.filter(({ name }) => matches(name, wanted)), [answer, wanted]);
  return {
    folders,
    isFull: folders !== undefined && folders.length >= MOST,
    looking: wanted !== "" && asked !== wanted,
    problem,
    again: () => setTurn((count) => count + 1),
  };
}
