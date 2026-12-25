import { Copy, ExternalLink, NotebookText } from "lucide-react";
import type { Note } from "@/api/types";
import { Marked } from "@/components/marked";
import type { MenuGroups } from "@/components/ui/menu";
import { copyWithWord } from "@/lib/copy";
import { shortAgo } from "@/lib/time";
import { inApp } from "@/lib/windows";
import { withoutSigns } from "@/lib/words";
import { usePlace } from "@/overview/context";
import { SayButton } from "@/overview/items";
import { cover, Row } from "@/overview/row";
import { openNoteOf } from "@/project/actions";
import { text } from "@/text";

interface NoteLineProps {
  note: Note;
  now: number;
  /** Several lines of it, where there is room. */
  roomy?: boolean;
}

/** A note: its name, when it was changed, and how it begins, or the words that were looked for. */
export function NoteLine({ note, now, roomy }: NoteLineProps) {
  const { project, say } = usePlace();
  const { name, path, changed } = note;
  const words = text.notes;
  const { text: said, marks } = withoutSigns(note.text, note.marks);
  // Only the app can open a file of the Mac. In a browser the words are only read.
  const opens = inApp();
  const groups: MenuGroups = [
    [
      ...(say ? [{ label: say.label, icon: say.icon, run: () => say.run(path), takesFocus: true }] : []),
      ...(opens ? [{ label: words.open, icon: ExternalLink, run: () => void openNoteOf(project.id, path) }] : []),
      { label: words.copyPath, icon: Copy, run: () => void copyWithWord(path) },
    ],
  ];
  return (
    <Row
      mark={<NotebookText aria-hidden="true" className="text-muted-foreground" />}
      tool={<SayButton say={say} words={path} about={name} />}
      menu={{ label: words.actions(name), groups }}
      isAlive={opens}
    >
      <div>
        <p className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 truncate">{name}</span>
          <time dateTime={changed} className="ms-auto shrink-0 text-label text-muted-foreground tabular-nums">
            {shortAgo(changed, now)}
          </time>
        </p>
        <p className={roomy ? "line-clamp-2 text-muted-foreground" : "truncate text-muted-foreground"}>
          <Marked text={said} marks={marks} />
        </p>
        {opens ? (
          <button
            type="button"
            aria-label={name}
            title={words.open}
            onClick={() => void openNoteOf(project.id, path)}
            className={cover}
          />
        ) : null}
      </div>
    </Row>
  );
}
