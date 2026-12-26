import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "wouter";

type Changes = Record<string, string | undefined>;

/** Values that live in the address: a reload and a link keep them. */
export function useAddress(): { get(name: string): string | undefined; set(changes: Changes): void } {
  const [path, navigate] = useLocation();
  const [params] = useSearchParams();
  const set = useCallback(
    (changes: Changes) => {
      const next = new URLSearchParams(window.location.search);
      for (const [name, value] of Object.entries(changes)) {
        if (value) next.set(name, value);
        else next.delete(name);
      }
      navigate(next.size > 0 ? `${path}?${next}` : path, { replace: true, state: window.history.state });
    },
    [navigate, path],
  );
  return { get: (name) => params.get(name) ?? undefined, set };
}

const PAUSE = 300;

/**
 * Words that are being typed: in the field at once, in the address after a pause. Safari allows only a hundred changes
 * of the address in half a minute, and a letter is a change. `first`: typed already, and not in the address yet.
 */
export function useWords(kept: string, keep: (words: string) => void, first = kept): [string, (words: string) => void] {
  const [words, setWords] = useState(first);
  const told = useRef(kept);

  // The address was changed by something else, for example by a step back.
  useEffect(() => {
    if (kept === told.current) return;
    told.current = kept;
    setWords(kept);
  }, [kept]);

  useEffect(() => {
    if (words === told.current) return;
    const timer = setTimeout(() => {
      told.current = words;
      keep(words);
    }, PAUSE);
    return () => clearTimeout(timer);
  }, [words, keep]);

  return [words, setWords];
}
