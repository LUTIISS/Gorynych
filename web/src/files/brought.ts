import { useEffect, useLayoutEffect, useRef } from "react";
import { isProfile, openProfile } from "@/profile/file";
import { isCovered } from "@/state/shortcuts";
import { createStore } from "@/state/store";
import { areMeant, type Offered, offeredBy } from "./offer";

/** The message that is being written, and takes what is pasted or dropped. */
interface Taker {
  /** The id of its field. */
  field: string;
  take(offered: Offered): void;
}

const takers = createStore<readonly Taker[]>([]);

/** Something is being carried over the page right now, and there is a message that would take it. */
export const isCarried = createStore(false);

/** While this component is on the page, its message takes what is brought. The last one that has come is the one in front. */
export function useTaker(field: string, take: (offered: Offered) => void) {
  const latest = useRef(take);
  useLayoutEffect(() => {
    latest.current = take;
  });
  useEffect(() => {
    const taker: Taker = { field, take: (offered) => latest.current(offered) };
    takers.set([...takers.get(), taker]);
    return () => takers.set(takers.get().filter((other) => other !== taker));
  }, [field]);
}

/** Behind a dialog nothing is taken: it is not seen where it would go. */
const inFront = () => (isCovered() ? undefined : takers.get().at(-1));

/** A browser says every now and then that something is still over the page. When it stops, the hand has gone with it. */
const STILL = 400;

/** Files from other programs, dropped anywhere into the page or pasted, go beside the message that is being written. */
export function watchBrought() {
  // A picture of the page itself that is dragged out of it.
  let isOurs = false;
  let gone: ReturnType<typeof setTimeout> | undefined;
  const isForUs = ({ dataTransfer }: DragEvent) => !isOurs && dataTransfer?.types.includes("Files");

  document.addEventListener("dragstart", () => (isOurs = true));
  // Nothing tells of the end when the picture has left the page meanwhile. But while something is dragged, no pointer moves.
  for (const kind of ["dragend", "pointermove"]) document.addEventListener(kind, () => (isOurs = false), { passive: true });
  document.addEventListener("dragover", (event) => {
    if (!isForUs(event)) return;
    // Also where nobody takes it: otherwise the browser would open the file in place of the page.
    event.preventDefault();
    const taker = inFront();
    // What it is called is not told before it is let go, and it may be a profile, which nobody has to take.
    event.dataTransfer!.dropEffect = taker || !isCovered() ? "copy" : "none";
    isCarried.set(taker !== undefined);
    clearTimeout(gone);
    gone = setTimeout(() => isCarried.set(false), STILL);
  });
  document.addEventListener("drop", (event) => {
    if (!isForUs(event)) return;
    event.preventDefault();
    clearTimeout(gone);
    isCarried.set(false);
    // Wherever it is let go it means the whole app and not the message under it.
    const [file] = event.dataTransfer!.files;
    if (file && isProfile(file) && !isCovered()) return openProfile(file);
    inFront()?.take(offeredBy(event.dataTransfer!));
  });

  document.addEventListener("paste", (event) => {
    const { target, clipboardData } = event;
    const taker = inFront();
    if (!taker || !clipboardData) return;
    // Another field takes words and nothing else.
    const isOther = target instanceof Element && target.matches("input, textarea") && target.id !== taker.field;
    if (isOther || !areMeant([...clipboardData.files], clipboardData.getData("text/plain"))) return;
    event.preventDefault();
    taker.take(offeredBy(clipboardData));
  });
}
