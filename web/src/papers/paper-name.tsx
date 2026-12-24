import { Lock } from "lucide-react";
import { createContext, type MouseEvent, type ReactNode, use, useMemo } from "react";
import type { Paper } from "@/api/types";
import { chatAddress, inApp } from "@/lib/windows";
import { showNotice } from "@/state/notice";
import { text } from "@/text";
import { KindIcon } from "./kinds";
import { piecesOf } from "./said";
import { useOpenPaper } from "./use-open";

interface Named {
  chatId: string;
  papers: readonly Paper[];
}

const NamedContext = createContext<Named | null>(null);

/** Around words in which files are named. */
export function NamedPapers({ chatId, papers, children }: Named & { children: ReactNode }) {
  return <NamedContext value={useMemo(() => ({ chatId, papers }), [chatId, papers])}>{children}</NamedContext>;
}

/** One of them, by its place in the list. The words of a link stay, because an agent has chosen them. */
export function PaperMark({ place, children }: { place: number; children?: ReactNode }) {
  const named = use(NamedContext);
  const paper = named?.papers[place];
  return paper ? <PaperName chatId={named.chatId} paper={paper} label={children} /> : children;
}

/** Words of a person, in which the files are marked. */
export function WordsWithPapers({ words }: { words: string }) {
  const named = use(NamedContext);
  if (!named || named.papers.length === 0) return words;
  return piecesOf(words, named.papers).map((piece, place) =>
    typeof piece === "string" ? piece : <PaperName key={place} chatId={named.chatId} paper={piece} />,
  );
}

const isEmpty = (label: ReactNode) => label === undefined || label === null || (Array.isArray(label) && label.length === 0);

interface PaperNameProps {
  chatId: string;
  paper: Paper;
  label?: ReactNode;
}

/** A file between words. It is a piece of the line and no card: an answer stays a text. */
export function PaperName({ chatId, paper, label }: PaperNameProps) {
  const open = useOpenPaper(chatId);
  const { said, path, name, kind, line, but } = paper;
  if (but === "gone" || but === "secret") return <NoPaper paper={paper}>{isEmpty(label) ? said : label}</NoPaper>;
  const onClick = (event: MouseEvent) => {
    // With Command it is a page of its own, as every link. The app has no pages beside this one.
    if ((event.metaKey || event.ctrlKey) && !inApp()) return;
    event.preventDefault();
    open(paper);
  };
  return (
    <a
      href={`${chatAddress(chatId)}?${new URLSearchParams({ open: "paper", for: path })}`}
      title={line === undefined ? path : `${path}, ${text.papers.line(line)}`}
      onClick={onClick}
      className="paper-name"
    >
      <span className="paper-sign">
        <KindIcon kind={kind} />
      </span>
      {isEmpty(label) ? name : label}
      {line === undefined ? null : <span className="text-muted-foreground tabular-nums">:{line}</span>}
    </a>
  );
}

/** It has gone, or is never shown. It stays the word that it was, only quieter, and says why when somebody asks. */
function NoPaper({ paper: { path, but }, children }: { paper: Paper; children: ReactNode }) {
  const [title, words] = text.papers.why[but!];
  const reason = `${path}. ${title}. ${words}`;
  return (
    <button
      type="button"
      title={reason}
      onClick={() => showNotice(`${title}. ${words}`)}
      className="inline rounded-sm text-start text-muted-foreground wrap-anywhere hover:text-soft-foreground"
    >
      {but === "secret" ? (
        <span className="paper-sign">
          <Lock aria-hidden="true" />
        </span>
      ) : null}
      {children}
    </button>
  );
}
