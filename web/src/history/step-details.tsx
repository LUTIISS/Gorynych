import { ChevronRight, Copy, ExternalLink, MessageSquarePlus } from "lucide-react";
import { useMemo, useState } from "react";
import type { Chat, HistoryFile, HistoryStep } from "@/api/types";
import { SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { copyWithWord } from "@/lib/copy";
import { useSlow } from "@/lib/use-slow";
import { Count, Hunks } from "@/library/changes";
import { filesOf, type Hunk } from "@/library/difference";
import { usePlace } from "@/overview/context";
import { useBeginChat } from "@/project/begin-chat";
import { ChatChip } from "@/project/chat-chip";
import { chip, chipToPress } from "@/project/part";
import { text } from "@/text";
import type { Sign } from "./rows";
import { useChange, useStep } from "./shelf";
import { Signs } from "./signs";

const SHORT = 7;
/** So many files and lines are seen before the rest is asked for. */
const FILES = 12;
const LINES = 200;

interface StepDetailsProps {
  id: string;
  step: HistoryStep;
  chat?: Chat;
  /** Those that had no room beside its title. */
  signs: readonly Sign[];
  color: string;
}

/** What a commit has changed, in the words of its message and file by file, and where to go from here. */
export function StepDetails({ id, step, chat, signs, color }: StepDetailsProps) {
  const { project } = usePlace();
  const begin = useBeginChat();
  const { value, isLoading, problem, again } = useStep(project.id, step.hash);
  const isSlow = useSlow(value === undefined && isLoading);
  const short = step.hash.slice(0, SHORT);
  const words = text.history;
  return (
    <section id={id} aria-label={words.details} className="flex min-w-0 flex-col gap-3 px-2 pt-2 pb-4 text-small">
      {value?.body ? <p className="max-w-read whitespace-pre-line text-soft-foreground wrap-anywhere">{value.body}</p> : null}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {chat ? <ChatChip chat={chat} /> : null}
        <Signs signs={signs} color={color} />
        <button type="button" onClick={() => void copyWithWord(step.hash)} aria-label={`${words.copyHash}: ${short}`} className={chipToPress}>
          <span className={cn(chip, "font-mono")}>
            {short}
            <Copy aria-hidden="true" />
          </span>
        </button>
        {value?.url ? (
          <a href={value.url} target="_blank" rel="noreferrer" className={chipToPress}>
            <span className={chip}>
              {words.openThere}
              <ExternalLink aria-hidden="true" />
            </span>
          </a>
        ) : null}
        <button type="button" onClick={() => begin({ projectId: project.id, words: words.askWords(short, step.subject) })} className={chipToPress}>
          <span className={chip}>
            <MessageSquarePlus aria-hidden="true" />
            {words.ask}
          </span>
        </button>
      </div>
      {value ? (
        <Files hash={step.hash} files={value.files} />
      ) : problem !== undefined ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 text-soft-foreground">{words.stepFailed(problem)}</p>
          <Button variant="ghost" size="compact" onClick={again}>
            {text.common.retry}
          </Button>
        </div>
      ) : isSlow ? (
        <SkeletonRows count={2} className="h-row rounded-md" />
      ) : null}
    </section>
  );
}

function Files({ hash, files }: { hash: string; files: readonly HistoryFile[] }) {
  const [showsAll, setShowsAll] = useState(false);
  const words = text.history;
  if (files.length === 0) return <p className="text-muted-foreground">{words.noFiles}</p>;
  // One single line is never hidden: the way to it would take as much room as the line itself.
  const shown = showsAll || files.length <= FILES + 1 ? files : files.slice(0, FILES);
  return (
    <div className="min-w-0">
      <ul aria-label={words.files(files.length)} className="min-w-0 divide-y overflow-clip rounded-lg border bg-card">
        {shown.map((file) => (
          <FileOfStep key={file.path} hash={hash} file={file} isOnly={files.length === 1} />
        ))}
      </ul>
      {shown.length < files.length ? (
        <Button variant="ghost" size="compact" onClick={() => setShowsAll(true)} className="mt-1 font-normal text-muted-foreground">
          {words.more(files.length - shown.length)}
        </Button>
      ) : null}
    </div>
  );
}

function FileOfStep({ hash, file, isOnly }: { hash: string; file: HistoryFile; isOnly: boolean }) {
  // A single file is what one has opened the commit for.
  const [isOpen, setOpen] = useState(isOnly);
  const cut = file.path.lastIndexOf("/") + 1;
  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setOpen(!isOpen)}
        className="flex min-h-control w-full min-w-0 items-center gap-2 px-2.5 py-1 text-start transition-colors duration-150 hover:bg-hover"
      >
        <ChevronRight aria-hidden="true" className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform duration-150", isOpen && "rotate-90")} />
        {/* The name of the file is never the part that is cut */}
        <span className="flex min-w-0 flex-1">
          <span className="truncate text-muted-foreground">{file.path.slice(0, cut)}</span>
          <span className="max-w-full shrink-0 truncate">{file.path.slice(cut)}</span>
        </span>
        {file.added === undefined || file.removed === undefined ? null : <Count added={file.added} removed={file.removed} />}
      </button>
      {isOpen ? <Change hash={hash} path={file.path} /> : null}
    </li>
  );
}

/** The first `most` lines of all places that have changed. */
function firstOf(hunks: readonly Hunk[], most: number): Hunk[] {
  let left = most;
  return hunks.flatMap((hunk) => {
    const some = hunk.slice(0, left);
    left -= some.length;
    return some.length > 0 ? [some] : [];
  });
}

function Change({ hash, path }: { hash: string; path: string }) {
  const { project } = usePlace();
  const { value, isLoading, problem, again } = useChange(project.id, hash, path);
  const [showsAll, setShowsAll] = useState(false);
  const isSlow = useSlow(value === undefined && isLoading);
  const hunks = useMemo(() => (value === undefined ? undefined : filesOf(value).flatMap((file) => file.hunks)), [value]);
  const words = text.history;
  if (!hunks) {
    if (problem !== undefined) {
      return (
        <div role="alert" className="flex flex-wrap items-center gap-2 px-2.5 pb-2">
          <p className="min-w-0 text-soft-foreground">{words.stepFailed(problem)}</p>
          <Button variant="ghost" size="compact" onClick={again}>
            {text.common.retry}
          </Button>
        </div>
      );
    }
    return isSlow ? <SkeletonRows count={1} className="mx-2.5 mb-2 h-row rounded-md" /> : null;
  }
  if (hunks.length === 0) return <p className="px-2.5 pb-2.5 text-muted-foreground">{words.noLines}</p>;
  const all = hunks.reduce((sum, hunk) => sum + hunk.length, 0);
  const isCut = !showsAll && all > LINES;
  return (
    <section aria-label={words.changeOf(path)}>
      <Hunks hunks={isCut ? firstOf(hunks, LINES) : hunks} isInside />
      {isCut ? (
        <Button variant="ghost" size="compact" onClick={() => setShowsAll(true)} className="m-1 font-normal text-muted-foreground">
          {words.moreLines(all - LINES)}
        </Button>
      ) : null}
    </section>
  );
}
