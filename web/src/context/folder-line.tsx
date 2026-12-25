import { NotebookText, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { ContextFolder } from "@/api/types";
import { ChatLink } from "@/components/chat-link";
import { nameOf } from "@/folders/paths";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { shortPath } from "@/lib/path";
import { ago } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { providerNames, text } from "@/text";

interface FolderLineProps {
  path: string;
  /** Nothing until the Mac has looked. A drive that sleeps takes its time. */
  facts: ContextFolder | undefined;
  isLooking?: boolean;
  /** Nobody uses it here: it is only told what it is. */
  isOff?: boolean;
  /** What can be done with it. */
  children?: ReactNode;
}

/** A folder with context: what it is called, where it lies, and whether it works. */
export function FolderLine({ path, facts, isLooking = false, isOff, children }: FolderLineProps) {
  const isSlow = useSlow(isLooking && !facts);
  const isWell = facts === undefined || facts.access === "there";
  return (
    <li className="flex min-w-0 items-start gap-3 px-4 py-2.5 text-small">
      {isWell ? (
        <NotebookText aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      ) : (
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
      )}
      <div className={cn("min-w-0 flex-1", isOff && "opacity-60")}>
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="font-medium wrap-anywhere">{nameOf(path)}</span>
          <span className="min-w-0 truncate font-mono text-muted-foreground" title={path}>
            {shortPath(path)}
          </span>
        </p>
        {isOff ? null : facts ? (
          <State facts={facts} />
        ) : isSlow ? (
          <p role="status" className="mt-0.5 text-muted-foreground">
            {text.context.state.looking}
          </p>
        ) : null}
      </div>
      {children}
    </li>
  );
}

function State({ facts: { access, notes, most, changed, read } }: { facts: ContextFolder }) {
  const now = useNow();
  const words = text.context.state;
  if (access !== "there") return <p className="mt-0.5 text-warning">{words[access]}</p>;
  return (
    <p className="mt-0.5 text-muted-foreground">
      {notes > 0 && changed ? words.notes(notes, ago(changed, now)) : words.empty}
      {". "}
      {most === undefined ? null : `${words.most(most)}. `}
      {read ? (
        <ChatLink chatId={read.chatId} className="rounded-sm underline-offset-2 hover:text-foreground hover:underline pointer-coarse:py-3.25">
          {words.read(providerNames[read.provider], ago(read.at, now))}
        </ChatLink>
      ) : (
        words.unread
      )}
    </p>
  );
}
