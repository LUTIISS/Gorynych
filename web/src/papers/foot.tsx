import { MessageSquarePlus } from "lucide-react";
import { createContext, type ReactNode, type RefObject, use, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { text } from "@/text";
import { WayContext } from "./folder-row";
import { Leaf } from "./leaf";

/** The part of a file that somebody has something to say about. Without anything it is all of it. */
export interface About {
  page?: number;
  /** The first line and the last. */
  lines?: readonly [number, number];
  /** Words that are selected in it. */
  quote?: string;
  /** Of a table, as it calls it itself: B12. */
  cell?: string;
  /** The sheet of the table, when there are several. */
  sheet?: string;
  /** Of a sound or a film: 1:24. */
  at?: string;
}

/** Leads from a file to the field of the message. Where there is no such field there is nothing. */
export const RemarkContext = createContext<((about: About) => void) | null>(null);

/** Below what is shown: the way through it, and the way to say something about what one sees. */
export function Foot({ about = {}, children }: { about?: About; children?: ReactNode }) {
  const say = use(RemarkContext);
  const way = use(WayContext);
  if (!say && !children && !way) return null;
  // What a file has here itself comes first. The way to the others has a row of its own then, or nobody could tell which arrow leads where.
  const isOnlyWay = way !== null && !children;
  return (
    <div className="@container shrink-0 border-t">
      <div className="flex items-center gap-0.5 px-1.5 py-1">
        {isOnlyWay ? <Leaf way={way} /> : children}
        <span className="flex-1" />
        {say ? (
          <Button
            variant="ghost"
            size="compact"
            // The words that are selected stay selected, so that one still sees what one is writing about.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => say(about)}
          >
            <MessageSquarePlus />
            {text.papers.say(about)}
          </Button>
        ) : null}
      </div>
      {way && !isOnlyWay ? (
        <div className="border-t px-1.5 py-1">
          <Leaf way={way} isNamed />
        </div>
      ) : null}
    </div>
  );
}

/** One line about what is shown, where it is not all that somebody could expect. */
export function Note({ children }: { children: ReactNode }) {
  return <p className="shrink-0 border-t bg-card px-4 py-2 text-small text-muted-foreground">{children}</p>;
}

/** Longer than this nobody quotes: the beginning says which place it is. */
const LONGEST = 160;

/** What is selected in a text: lines where they have numbers, and words where they have none. */
export function useSelectedIn(box: RefObject<HTMLElement | null>): About {
  const [about, setAbout] = useState<About>({});
  useEffect(() => {
    const look = () => {
      const selection = document.getSelection();
      const [from, to] = [selection?.anchorNode, selection?.focusNode];
      const { current: element } = box;
      if (!selection || selection.isCollapsed || !from || !to || !element?.contains(from) || !element.contains(to)) {
        return setAbout((before) => (before.lines || before.quote ? {} : before));
      }
      const lineOf = (node: Node) => {
        const line = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>("[data-line]")?.dataset.line;
        return line === undefined ? undefined : Number(line);
      };
      const [one, other] = [lineOf(from), lineOf(to)];
      if (one !== undefined && other !== undefined) return setAbout({ lines: one < other ? [one, other] : [other, one] });
      const quote = selection.toString().replace(/\s+/g, " ").trim();
      setAbout(quote ? { quote: quote.length > LONGEST ? `${quote.slice(0, LONGEST).trimEnd()}…` : quote } : {});
    };
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, [box]);
  return about;
}
