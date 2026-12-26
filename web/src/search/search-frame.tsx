import { Search } from "lucide-react";
import { Dialog } from "radix-ui";
import { type InputHTMLAttributes, type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useFocusReturn } from "@/components/ui/dialog";
import { useWords } from "@/lib/address";
import { cn } from "@/lib/cn";
import { later } from "@/lib/later";
import { isSecret } from "@/pasted/read";
import { text } from "@/text";

export interface SurfaceProps {
  /** The words it opens with. They live in the address, so a step back from a found message leads to the same list. */
  words: string;
  onWords(words: string): void;
  onClose(): void;
  /** Closes, and does something once the page under the search is the page again. */
  onLeave(then: () => void): void;
}

/** Everything that is found. It is fetched after the first screen, and the field does not wait for it. */
const Surface = later(() => import("@/later/places").then((file) => file.SearchSurface), FieldFirst);

/** One surface for finding: in the middle of a wide screen, over the whole of a phone. */
export function SearchDialog({ open, onClose, ...content }: SurfaceProps & { open: boolean }) {
  // Opened again while it still fades away, it begins anew, without the words of the last time.
  const [turn, setTurn] = useState({ open, count: 0 });
  if (turn.open !== open) setTurn({ open, count: open ? turn.count + 1 : turn.count });
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-x-0 top-app-top flex h-app justify-center bg-veil data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in md:p-6 md:pt-24">
          <Panel>
            <Surface key={turn.count} {...content} onClose={onClose} />
          </Panel>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Panel({ children }: { children: ReactNode }) {
  const returnFocus = useFocusReturn();
  return (
    <Dialog.Content
      aria-describedby={undefined}
      onCloseAutoFocus={returnFocus}
      className={cn(
        "flex h-full w-full min-w-0 flex-col bg-card pt-safe-top text-body outline-none",
        "md:h-fit md:max-h-full md:max-w-palette md:rounded-2xl md:border md:pt-0 md:shadow-soft",
        "data-[state=closed]:animate-fade-out data-[state=open]:animate-pop-in",
      )}
    >
      <Dialog.Title className="sr-only">{text.search.title}</Dialog.Title>
      {children}
    </Dialog.Content>
  );
}

/**
 * Whoever has pressed Command K types at once, also in the first second of the page. Without a field those letters would go into the
 * message. The search that comes in its place finds them in the address.
 */
function FieldFirst({ words: kept, onWords, onClose }: SurfaceProps) {
  const keep = useCallback((next: string) => onWords(isSecret(next) ? "" : next), [onWords]);
  const [words, setWords] = useWords(kept, keep);
  const typed = useRef({ words, keep });
  useLayoutEffect(() => {
    typed.current = { words, keep };
  });
  useLayoutEffect(() => () => typed.current.keep(typed.current.words), []);
  return <SearchLine words={words} onWords={setWords} onClose={onClose} />;
}

interface SearchLineProps extends InputHTMLAttributes<HTMLInputElement> {
  words: string;
  onWords(words: string): void;
  onClose(): void;
}

/** The field of the search and the way out of it. */
export function SearchLine({ words, onWords, onClose, ...field }: SearchLineProps) {
  return (
    <div className="flex shrink-0 items-center gap-1 border-b ps-4 pe-1.5">
      <Search aria-hidden="true" className="size-4.5 shrink-0 text-muted-foreground" />
      <input
        type="search"
        aria-label={text.search.placeholder}
        placeholder={text.search.placeholder}
        value={words}
        onChange={(event) => onWords(event.target.value)}
        autoFocus
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        className="h-14 min-w-0 flex-1 appearance-none bg-transparent px-2 text-field outline-none placeholder:truncate"
        {...field}
      />
      <Button variant="ghost" size="compact" onClick={onClose}>
        {text.common.cancel}
      </Button>
    </div>
  );
}
