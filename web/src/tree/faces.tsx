import { type ReactNode, useId } from "react";
import { Pill } from "@/components/ui/pill";
import { cn } from "@/lib/cn";
import { useWaitingCount } from "@/state/data";
import { text } from "@/text";
import type { Face } from "./state";

interface FacesProps {
  value: Face;
  onChange(face: Face): void;
  /** The one that is shown already was pressed. */
  onAgain(): void;
  /** Those who wait stand first in the list of chats, and right now one sees them there. */
  seesWaiting: boolean;
}

const faces: { face: Face; label: string }[] = [
  { face: "chats", label: text.tree.chats },
  { face: "files", label: text.tree.files },
];

/** What the list below shows: the chats, or the files in which they work. */
export function Faces({ value, onChange, onAgain, seesWaiting }: FacesProps) {
  const name = useId();
  const waiting = useWaitingCount();
  const one = (face: Face, label: ReactNode) => (
    <label
      key={face}
      className={cn(
        "relative flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md text-small font-medium pointer-coarse:h-control",
        "text-muted-foreground transition-colors duration-150 hover:text-foreground",
        "has-checked:bg-selected has-checked:text-foreground",
        "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
      )}
    >
      <input
        type="radio"
        name={name}
        value={face}
        checked={face === value}
        onChange={() => onChange(face)}
        onClick={() => face === value && onAgain()}
        className="absolute inset-0 cursor-pointer appearance-none opacity-0"
      />
      {label}
      {/* They stand first in that list. Whoever looks at the files, or further down, does not see it */}
      {face === "chats" && !seesWaiting && waiting > 0 ? (
        <Pill tone="warning" className="px-1.5 py-0 text-label tabular-nums">
          <span aria-hidden="true">{waiting}</span>
          <span className="sr-only">{text.nav.needsMeCount(waiting)}</span>
        </Pill>
      ) : null}
    </label>
  );
  return (
    <div role="radiogroup" aria-label={text.tree.faces} className="flex rounded-lg border bg-sunken p-0.5">
      {faces.map(({ face, label }) => one(face, label))}
    </div>
  );
}
