import { Lock } from "lucide-react";
import { type KeyboardEvent, useMemo } from "react";
import type { Finds, FoundFile } from "@/api/types";
import { MoreButton, WithContextMenu } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { KindIcon } from "@/papers/kinds";
import { MiddleName } from "@/papers/middle-name";
import { closePreview, pageInPreview, pointAt, pointAway, showByKeys } from "@/papers/pointed";
import { text } from "@/text";
import { colourOf, HandMark, StateSign } from "./sign";
import type { Lying, useLyingActions } from "./use-actions";

type Actions = ReturnType<typeof useLyingActions>;

interface FoundListProps {
  finds: Finds;
  label: string;
  actions: Actions;
}

const lying = (file: FoundFile): Lying => ({ ...file, name: file.way.split("/").at(-1)! });

/** Files one under another, wherever they lie: what was found by its name, or what nobody has committed. */
export function FoundList({ finds: { files, more }, label, actions }: FoundListProps) {
  const now = useNow();
  return (
    <div data-list-of-files className="scroller quiet-scrollbar fade-below min-h-24 flex-1 px-2.5 pb-8" onKeyDown={walk}>
      <ul aria-label={label}>
        {files.map((file) => (
          <Line key={file.way} file={file} actions={actions} now={now} />
        ))}
      </ul>
      {more ? <p className="px-2 py-1.5 text-small text-muted-foreground">{text.papers.inside.more(more)}</p> : null}
    </div>
  );
}

/** Up and down as in every list. */
function walk(event: KeyboardEvent<HTMLElement>) {
  const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
  if (by === 0) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("button[data-row]")];
  event.preventDefault();
  rows[rows.indexOf(document.activeElement as HTMLElement) + by]?.focus();
}

function Line({ file, actions: { deskOf, wanted, open, show, menuOf }, now }: { file: FoundFile; actions: Actions; now: number }) {
  const one = useMemo(() => lying(file), [file]);
  const { name, way, kind, state, secret, by } = one;
  const folder = way.slice(0, -name.length - 1);
  const paper = wanted(one);
  return (
    <WithContextMenu groups={menuOf(one)}>
      <li className="group/line relative flex items-center rounded-lg hover:bg-hover has-[button[data-state=open]]:bg-hover">
        <button
          type="button"
          data-row
          title={way}
          onClick={(event) => {
            const page = pageInPreview(event.currentTarget, paper.path);
            closePreview();
            if (secret) show(one);
            else open({ ...paper, page });
          }}
          onPointerMove={secret ? undefined : (event) => pointAt(event, deskOf, paper)}
          onPointerLeave={pointAway}
          onKeyDown={(event) => {
            if (event.key !== " " || secret) return;
            event.preventDefault();
            showByKeys(event.currentTarget, deskOf, paper);
          }}
          onBlur={closePreview}
          className="flex min-h-row min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-start text-small"
        >
          {secret ? <Lock aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /> : <KindIcon kind={kind} className="size-4 shrink-0 text-muted-foreground" />}
          {/* The name keeps its room, and the folder takes what is left */}
          <span className="flex min-w-0 flex-1 items-baseline gap-2">
            <MiddleName name={name} className={cn("max-w-full shrink-0", colourOf(state))} />
            <span className="min-w-0 truncate text-label text-muted-foreground">{folder}</span>
          </span>
          {by ? <HandMark by={by} now={now} /> : null}
          {state ? <StateSign state={state} /> : null}
        </button>
        <span className="absolute inset-y-0 end-0.5 hidden items-center bg-hover group-hover/line:flex has-[[data-state=open]]:flex">
          <MoreButton label={text.tree.actions(name)} groups={menuOf(one)} tabIndex={-1} className="size-7" />
        </span>
      </li>
    </WithContextMenu>
  );
}
