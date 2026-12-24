import { useEffect } from "react";
import { TOUCH } from "@/lib/hooks";
import { readFiles } from "@/state/drafts";
import { useStore } from "@/state/store";
import { useTaker } from "./brought";
import { way } from "./files";
import { choose, type Offered } from "./offer";
import { type Held, NOTHING } from "./way";

export interface Files extends Held {
  take(offered: Offered): void;
  takeBack(key: string): void;
  /** One of those that have not arrived, or all of them. */
  again(key?: string): void;
  /** The person has read what was not taken. */
  close(): void;
}

/** The files beside a message that is being written. `field` is the id of the field for its words. */
export function useFiles(place: string, field: string): Files {
  const held = useStore(way.held, (all) => all[place] ?? NOTHING);

  // Begun in the page that has opened this window, or before the window was loaded again.
  useEffect(() => {
    const begun = readFiles(place);
    if (begun.length > 0 && !way.held.get()[place]) way.add(place, begun);
  }, [place]);

  const take = (offered: Offered) => {
    const { files, refused } = choose(offered, held.files.length);
    way.add(place, files, refused);
    // So that the words can follow at once. On a phone the keyboard would cover what has just been chosen.
    if (!matchMedia(TOUCH).matches) document.getElementById(field)?.focus({ preventScroll: true });
  };
  useTaker(field, take);

  return {
    ...held,
    take,
    takeBack: (key) => way.takeBack(place, key),
    again: (key) => way.again(place, key),
    close: () => way.add(place, []),
  };
}
