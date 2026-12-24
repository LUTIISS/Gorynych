import { LoaderCircle } from "lucide-react";
import { useId, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { text } from "@/text";

interface PathFieldProps {
  /** Where one is, as people write it. */
  path: string;
  /** What is being written instead, until Enter or Escape. */
  typed: string | undefined;
  onType(typed: string): void;
  onGo(typed: string): void;
  /** Down to the folders. */
  onDown(): void;
  busy: boolean;
  problem: string | undefined;
  /** It is what was written that is wrong. */
  invalid: boolean;
  ref: React.RefObject<HTMLInputElement | null>;
}

/** Shows where one is, and leads anywhere else: a path is typed or pasted, and Enter goes there. */
export function PathField({ path, typed, onType, onGo, onDown, busy, problem, invalid, ref }: PathFieldProps) {
  const id = useId();
  const pressed = useRef(false);

  // The end of a long path says more than its beginning.
  useLayoutEffect(() => {
    const field = ref.current;
    if (field && typed === undefined) field.scrollLeft = field.scrollWidth;
  }, [ref, path, typed]);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <div className="relative">
        <input
          ref={ref}
          aria-label={text.folders.path}
          aria-invalid={invalid || undefined}
          aria-describedby={problem === undefined ? undefined : id}
          value={typed ?? path}
          onChange={(event) => onType(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") onGo(typed ?? path);
            else if (event.key === "ArrowDown") onDown();
            else return;
            event.preventDefault();
          }}
          // As in the address of a browser: what is there gives way to what is typed or pasted next.
          onPointerDown={(event) => {
            pressed.current = document.activeElement !== event.currentTarget;
          }}
          onClick={(event) => {
            const { selectionStart, selectionEnd } = event.currentTarget;
            if (pressed.current && selectionStart === selectionEnd) event.currentTarget.select();
            pressed.current = false;
          }}
          onFocus={(event) => {
            if (!pressed.current) event.currentTarget.select();
          }}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          className={cn(
            "h-control w-full min-w-0 rounded-lg border bg-background px-3 font-mono text-field transition-colors duration-150",
            "hover:border-input pointer-fine:text-small",
            invalid && "border-danger hover:border-danger",
            busy && "pe-9",
          )}
        />
        {busy ? (
          <LoaderCircle
            role="status"
            aria-label={text.common.loading}
            className="absolute end-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
          />
        ) : null}
      </div>
      {problem === undefined ? null : (
        <p id={id} role="alert" className="text-small text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
