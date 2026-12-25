import { useId } from "react";
import { cn } from "@/lib/cn";
import { arrange, type Face, faces } from "@/overview/arrangement";
import { text } from "@/text";

/** In the place of a title: of what the overview speaks, and a press away the other. The choice stays, in every chat. */
export function FaceSwitch({ face }: { face: Face }) {
  const name = useId();
  const words = text.overview.faces;
  return (
    <div role="radiogroup" aria-label={words.label} className="flex gap-3.5">
      {faces.map((one) => (
        <label
          key={one}
          className={cn(
            "relative cursor-pointer rounded-sm text-title font-medium text-muted-foreground transition-colors duration-150",
            "hover:text-foreground has-checked:font-semibold has-checked:text-foreground",
            "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
          )}
        >
          <input
            type="radio"
            name={name}
            value={one}
            checked={one === face}
            onChange={() => arrange({ face: one })}
            // As high as a finger, over the line below as well.
            className="absolute -inset-x-1.5 -inset-y-1 cursor-pointer appearance-none opacity-0 pointer-coarse:-inset-x-1.75 pointer-coarse:-top-3 pointer-coarse:-bottom-5"
          />
          {words[one]}
        </label>
      ))}
    </div>
  );
}
