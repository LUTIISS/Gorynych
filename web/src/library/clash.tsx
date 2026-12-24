import { useMemo } from "react";
import type { OpenedSkill } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Hunks, Sides } from "@/library/changes";
import { type Draft, linesOf } from "@/library/desk";
import { compare } from "@/library/difference";
import { desk, keyOf } from "@/library/shelf";
import { hideNotice, showNotice } from "@/state/notice";
import { text } from "@/text";

interface ClashProps {
  opened: OpenedSkill;
  place?: string;
  draft: Draft;
  onBack(): void;
}

/** Takes the words of the person away, and gives them back with a press. */
export function dropDraft(key: string) {
  const dropped = desk.drop(key);
  if (!dropped) return;
  const back = () => {
    hideNotice();
    desk.put(key, dropped);
  };
  showNotice(text.library.editsUndone, { label: text.actions.undo, run: back });
}

/** Somebody has changed the skill while the person was writing. Both texts are seen, and the person decides. */
export function Clash({ opened, place, draft, onBack }: ClashProps) {
  const key = keyOf(opened.skill.id, place);
  const hunks = useMemo(() => compare(linesOf(opened.text), draft.text), [opened, draft.text]);
  const words = text.library;
  return (
    <section aria-label={words.clash} className="flex flex-col gap-4">
      <div>
        <h2 className="text-title font-semibold">{words.clash}</h2>
        <p className="mt-0.5 text-soft-foreground">{words.clashText}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={draft.isSaving} onClick={() => void desk.save(key, opened, true)}>
          {draft.isSaving ? words.saving : words.keepMine}
        </Button>
        <Button onClick={() => dropDraft(key)}>{words.takeTheirs}</Button>
        <Button variant="ghost" onClick={onBack}>
          {words.clashBack}
        </Button>
      </div>
      {draft.problem ? (
        <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {draft.problem}
        </p>
      ) : null}
      {hunks.length > 0 ? (
        <div className="flex flex-col gap-2">
          <Sides removed={words.theirs} added={words.mine} />
          <Hunks hunks={hunks} />
        </div>
      ) : (
        <p className="text-small text-muted-foreground">{words.sameWords}</p>
      )}
    </section>
  );
}
