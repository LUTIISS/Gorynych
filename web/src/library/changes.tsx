import { Pill } from "@/components/ui/pill";
import { cn } from "@/lib/cn";
import { type Mark, piecesOf } from "@/lib/words";
import type { ChangedFile, Hunk, Line } from "@/library/difference";
import { text } from "@/text";

/** What has changed in a skill, file by file, with the words that are new marked inside of long lines. */
export function Changes({ files }: { files: ChangedFile[] }) {
  const words = text.library;
  if (files.length === 0) return <p className="text-small text-muted-foreground">{words.nothingChanged}</p>;
  return (
    <div className="flex flex-col gap-5">
      {files.map(({ path, state, isBinary, hunks }) => (
        <section key={path} aria-label={words.changesOf(path)} className="min-w-0">
          <h3 className="mb-2 flex min-w-0 items-center gap-2 text-small">
            <span className="min-w-0 font-mono text-soft-foreground wrap-anywhere">{path}</span>
            {state ? (
              <Pill tone={state === "new" ? "success" : "danger"} className="px-2 py-0 font-normal">
                {state === "new" ? words.fileNew : words.fileGone}
              </Pill>
            ) : null}
          </h3>
          {isBinary ? (
            <p className="text-small text-muted-foreground">{words.fileBinary}</p>
          ) : (
            <Hunks hunks={hunks} />
          )}
        </section>
      ))}
    </div>
  );
}

/** Whose lines are the red ones and whose the green ones, when nobody can say what was first. */
export function Sides({ removed, added }: { removed: string; added: string }) {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-small text-soft-foreground">
      {([["removed", removed], ["added", added]] as const).map(([kind, name]) => (
        <span key={kind} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn("flex size-4.5 items-center justify-center rounded-sm font-mono", looks[kind].line)}
          >
            {looks[kind].sign}
          </span>
          {name}
        </span>
      ))}
    </p>
  );
}

/** Places that have changed, one under another. What lies between them is left out. `isInside`: a frame is around it already. */
export function Hunks({ hunks, isInside = false }: { hunks: Hunk[]; isInside?: boolean }) {
  return (
    <div className={cn("divide-y bg-card font-mono text-small", isInside ? "border-t" : "overflow-clip rounded-lg border")}>
      {hunks.map((hunk, place) => (
        <div key={place} className="py-1.5">
          {hunk.map((line, at) => (
            <Row key={at} line={line} />
          ))}
        </div>
      ))}
    </div>
  );
}

const looks = {
  same: { sign: " ", line: "text-muted-foreground", mark: "" },
  added: { sign: "+", line: "bg-success-tint", mark: "bg-success/25" },
  removed: { sign: "−", line: "bg-danger-tint", mark: "bg-danger/25" },
} satisfies Record<Line["kind"], unknown>;

/** Told by its colour, by its sign, and to those who listen by the element. */
function Row({ line: { kind, text: words, marks = [] } }: { line: Line }) {
  const { sign, line, mark } = looks[kind];
  const Element = kind === "added" ? "ins" : kind === "removed" ? "del" : "span";
  return (
    <div className={cn("flex min-h-[1lh] ps-2 pe-3", line)}>
      <span aria-hidden="true" className="w-4 shrink-0 text-muted-foreground select-none">
        {sign}
      </span>
      <Element className="min-w-0 flex-1 whitespace-pre-wrap no-underline wrap-anywhere">
        <Marks words={words} marks={marks} className={mark} />
      </Element>
    </div>
  );
}

function Marks({ words, marks, className }: { words: string; marks: Mark[]; className: string }) {
  return piecesOf(words, marks).map((piece, place) =>
    piece.marked ? (
      <mark key={place} className={cn("rounded-xs text-inherit", className)}>
        {piece.text}
      </mark>
    ) : (
      piece.text
    ),
  );
}

/** "+12 −3". Whoever listens hears it in words. */
export function Count({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="shrink-0 text-small tabular-nums">
      <span aria-hidden="true" className="flex gap-1.5">
        {added > 0 ? <span className="text-success">+{added}</span> : null}
        {removed > 0 ? <span className="text-danger">{`−${removed}`}</span> : null}
      </span>
      <span className="sr-only">{text.library.lines(added, removed)}</span>
    </span>
  );
}
