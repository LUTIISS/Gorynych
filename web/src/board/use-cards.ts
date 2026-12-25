import {
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { showNotice } from "@/state/notice";
import { text } from "@/text";
import { byKeys, focusCard, neighbourOf } from "./keys";
import { type Held, useHold } from "./use-hold";

interface Wires<C extends string> {
  /** The part that scrolls sideways when the hand comes to its edge. */
  view: RefObject<HTMLElement | null>;
  /** From left to right. */
  columns: readonly C[];
  nameOf(column: C): string;
  /** A card as it would be taken into the hand. Nothing when it is not there any more. */
  cardAt(id: string): Held<C> | undefined;
  titleAt(id: string): string;
  /** Why a card that has nowhere to go stays where it is. */
  staysPut: string;
  drop(held: Held<C>): void;
}

/** Cards that are led with the hand and with the keyboard: on the board of the chats, and on the one of a team. */
export function useCards<C extends string>({ view, columns, nameOf, cardAt, titleAt, staysPut, drop }: Wires<C>) {
  const [stop, setStop] = useState<string>();
  /** What is said to those who listen. */
  const [said, setSaid] = useState("");
  const { held, setHeld, press } = useHold<C>({ view, drop });

  // The same function for every card and for good, so that a card that has not changed is not drawn again.
  const latest = useRef({ cardAt, press });
  useLayoutEffect(() => {
    latest.current = { cardAt, press };
  });
  const onPress = useCallback((event: PointerEvent<HTMLElement>, id: string) => {
    const card = latest.current.cardAt(id);
    if (card) latest.current.press(event, card);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const link = event.target as HTMLElement;
    const id = link.closest<HTMLElement>("[data-card]")?.dataset.card;
    if (!id || !link.matches("[data-go]") || event.metaKey || event.ctrlKey || event.altKey) return;
    if (held) {
      const step = byKeys(event.key, held, columns);
      if (!step) return;
      event.preventDefault();
      if (step.kind === "over") {
        setHeld({ ...held, over: step.column });
        setSaid(text.board.over(nameOf(step.column)));
      } else {
        setHeld(undefined);
        const column = held.over;
        const isMoved = step.kind === "put" && column !== undefined && column !== held.from;
        setSaid(isMoved ? text.board.put(titleAt(id), nameOf(column)) : text.board.back);
        if (isMoved) drop(held);
        focusCard(view, id);
      }
      return;
    }
    if (event.key === " ") {
      const card = cardAt(id);
      event.preventDefault();
      if (!card) return;
      if (card.targets.length === 0) return showNotice(staysPut);
      setHeld({ ...card, over: card.from });
      setSaid(text.board.taken(titleAt(id)));
      return;
    }
    const next = neighbourOf(link, event.key);
    if (!next) return;
    event.preventDefault();
    next.focus();
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const onFocus = ({ target }: FocusEvent<HTMLElement>) =>
    setStop(target.closest<HTMLElement>("[data-card]")?.dataset.card ?? stop);
  const onBlur = ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>) => {
    if (held && !currentTarget.contains(relatedTarget) && document.hasFocus()) setHeld(undefined);
  };

  return {
    held,
    said,
    onPress,
    /** Tab comes to one card: the last that was in focus, or the first of all. */
    stopAt: (first: string | undefined) => (stop !== undefined && cardAt(stop) !== undefined ? stop : first),
    /** For the element around all columns. */
    group: { onKeyDown, onFocus, onBlur },
  };
}
