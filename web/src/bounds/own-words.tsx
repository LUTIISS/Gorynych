import { useEffect, useRef, useState } from "react";
import { Area } from "@/components/ui/area";
import { changeBounds } from "@/state/bounds";
import { text } from "@/text";
import { LONGEST_WORDS, type Place } from "./bounds";

const PAUSE = 500;

/** What the Mac has not taken, by place. It is in the field again when somebody comes back to it. */
const left = new Map<Place, string>();

interface OwnWordsProps {
  place: Place;
  /** As they are kept. */
  words: string;
}

/** Kept when the person has stopped typing, and at the latest when they leave. */
export function OwnWords({ place, words }: OwnWordsProps) {
  const [typed, setTyped] = useState(() => left.get(place));
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; keep(): void }>(undefined);

  const keepNow = () => {
    clearTimeout(pending.current?.timer);
    pending.current?.keep();
  };
  useEffect(() => keepNow, []);

  const type = (next: string) => {
    setTyped(next);
    clearTimeout(pending.current?.timer);
    const keep = async () => {
      pending.current = undefined;
      if (!(await changeBounds(place, { words: next }))) return void left.set(place, next);
      left.delete(place);
    };
    pending.current = { timer: setTimeout(keep, PAUSE), keep };
  };

  return (
    <Area
      label={text.bounds.own}
      hint={text.bounds.ownHint}
      data-kept
      rows={3}
      value={typed ?? words}
      onChange={(event) => type(event.target.value)}
      onBlur={keepNow}
      placeholder={text.bounds.ownExample}
      maxLength={LONGEST_WORDS}
      autoComplete="off"
      className="field-sizing-content max-h-60 min-h-20 pointer-fine:text-small"
    />
  );
}
