import { type ReactNode, useId } from "react";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import type { Face } from "./state";

interface FacesProps {
  value: Face;
  onChange(face: Face): void;
}

const faces: { face: Face; label: string }[] = [
  { face: "chats", label: text.tree.chats },
  { face: "files", label: text.tree.files },
];

/** What the list below shows: the chats, or the files in which they work. */
export function Faces({ value, onChange }: FacesProps) {
  const name = useId();
  const one = (face: Face, label: ReactNode) => (
    <label
      key={face}
      className={cn(
        "relative flex h-7 flex-1 cursor-pointer items-center justify-center rounded-md text-small font-medium pointer-coarse:h-control",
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
        className="absolute inset-0 cursor-pointer appearance-none opacity-0"
      />
      {label}
    </label>
  );
  return (
    <div role="radiogroup" aria-label={text.tree.faces} className="flex rounded-lg border bg-sunken p-0.5">
      {faces.map(({ face, label }) => one(face, label))}
    </div>
  );
}
