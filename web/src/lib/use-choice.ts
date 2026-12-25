import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

interface Choice {
  active: number;
  /** For the field that keeps the focus. */
  field: {
    role: "combobox";
    "aria-expanded": boolean;
    "aria-autocomplete": "list";
    "aria-controls": string | undefined;
    "aria-activedescendant": string | undefined;
    onKeyDown(event: KeyboardEvent): void;
  };
  list: { id: string; role: "listbox" };
  option(place: number): {
    id: string;
    role: "option";
    "aria-selected": boolean;
    onPointerMove(): void;
  };
  /** Back to the first one, for example when other words are looked for. */
  reset(): void;
}

/**
 * A list led from a field: the focus stays where the words are typed, the arrows move the choice, and Enter takes it.
 * `onEnter` hears whether Command or Control was held. `start` is where the choice stands at first.
 */
export function useChoice(
  count: number,
  onEnter: (place: number, withCommand: boolean) => void,
  start = 0,
): Choice {
  const id = useId();
  const [wanted, setActive] = useState(start);
  const byKey = useRef(start > 0);
  const active = Math.min(wanted, Math.max(0, count - 1));
  const idOf = (place: number) => `${id}-${place}`;

  useEffect(() => {
    if (!byKey.current) return;
    byKey.current = false;
    document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [id, active]);

  const move = (step: number) => {
    byKey.current = true;
    setActive((active + step + count) % count);
  };

  return {
    active,
    field: {
      role: "combobox",
      "aria-expanded": count > 0,
      "aria-autocomplete": "list",
      // With nothing to choose from there may be no list either.
      "aria-controls": count > 0 ? id : undefined,
      "aria-activedescendant": count > 0 ? idOf(active) : undefined,
      onKeyDown(event) {
        if (count === 0 || event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown") move(1);
        else if (event.key === "ArrowUp") move(-1);
        else if (event.key === "Enter") onEnter(active, event.metaKey || event.ctrlKey);
        else return;
        event.preventDefault();
      },
    },
    list: { id, role: "listbox" },
    option: (place) => ({
      id: idOf(place),
      role: "option",
      "aria-selected": place === active,
      onPointerMove: () => setActive(place),
    }),
    reset: () => setActive(0),
  };
}
