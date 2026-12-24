import type { MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import type { Slash } from "@/slash/use-slash";
import { text } from "@/text";

/** The field keeps its focus, and with it the keyboard on the screen. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/**
 * For a finger: on the keyboard of a phone the slash is two screens away. It stands at the end of the empty field, where it
 * takes no room from those who are written to, and goes when the words come. The field leaves `ROOM_FOR_SLASH` for it.
 */
export const ROOM_FOR_SLASH = "pointer-coarse:pe-14 pointer-coarse:md:pe-14";

export function SlashButton({ slash, isEmpty }: { slash: Slash; isEmpty: boolean }) {
  if (!isEmpty && !slash.isOpen) return null;
  return (
    <Button
      variant="ghost"
      size="icon"
      className="absolute end-2 top-1 pointer-fine:hidden"
      aria-label={text.slash.open}
      aria-expanded={slash.isOpen}
      onMouseDown={keepFocus}
      onClick={slash.toggle}
    >
      <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-md border border-input font-mono text-small">
        /
      </span>
    </Button>
  );
}
