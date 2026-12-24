import { Undo2 } from "lucide-react";
import type { ReactNode } from "react";
import type { OpenedSkill } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Keys } from "@/components/ui/tooltip";
import { showCombo } from "@/lib/keys";
import { dropDraft } from "@/library/clash";
import type { Draft } from "@/library/desk";
import { desk, keyOf } from "@/library/shelf";
import { text } from "@/text";

/** Under the text, above the keyboard and the home bar. */
const bar = "shrink-0 border-t bg-background px-4 pt-2 above-home-bar md:px-6 keyboard:pb-2";

interface SaveBarProps {
  opened: OpenedSkill;
  place?: string;
  draft: Draft;
  onSave(): void;
}

/** There for as long as something is not saved: a word about it, if the person likes, and the way to save it. */
export function SaveBar({ opened, place, draft, onSave }: SaveBarProps) {
  const key = keyOf(opened.skill.id, place);
  const words = text.library;
  return (
    <form
      data-kept
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
      className={bar}
    >
      {draft.problem ? (
        <p role="alert" className="mb-2 rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {draft.problem}
        </p>
      ) : null}
      <div className="flex items-center gap-1.5">
        <input
          aria-label={words.note}
          placeholder={words.noteShort}
          value={draft.note}
          onChange={(event) => desk.note(key, event.target.value)}
          autoComplete="off"
          enterKeyHint="done"
          className="h-control w-full min-w-0 flex-1 rounded-lg border bg-background px-3 text-field placeholder:truncate pointer-fine:text-small"
        />
        <Button variant="ghost" size="icon" aria-label={words.undoEdits} title={words.undoEdits} onClick={() => dropDraft(key)} className="[&_svg]:size-4">
          <Undo2 />
        </Button>
        <Button type="submit" variant="primary" disabled={draft.isSaving}>
          {draft.isSaving ? words.saving : words.save}
          <span aria-hidden="true" className="opacity-70 pointer-coarse:hidden [&>kbd]:text-current">
            <Keys>{showCombo("mod+KeyS")}</Keys>
          </span>
        </Button>
      </div>
    </form>
  );
}

/**
 * Somebody has changed the skill meanwhile. It is told where nothing moves under the hands of the person who writes, and
 * the two texts are shown when they ask for them.
 */
export function ClashBar({ onShow }: { onShow(): void }) {
  const words = text.library;
  return (
    <Bar>
      <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-warning-mark" />
      <p role="status" className="min-w-0 flex-1 text-small">
        {words.clash}
      </p>
      <Button onClick={onShow}>{words.clashShow}</Button>
    </Bar>
  );
}

function Bar({ children }: { children: ReactNode }) {
  return (
    <div className={bar}>
      <div className="flex min-h-control items-center gap-3">{children}</div>
    </div>
  );
}
