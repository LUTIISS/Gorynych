import { Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { addRole, dropRole, keepRole } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Mode, Role } from "@/api/types";
import { Area } from "@/components/ui/area";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { allModes } from "@/lib/modes";
import { data, putRole, useData } from "@/state/data";
import { takesAlong } from "@/state/luggage";
import { hideNotice, showNotice } from "@/state/notice";
import { modeNames, text } from "@/text";

/** As the core takes them (crates/core/src/roles.rs). */
const LONGEST_NAME = 40;
const LONGEST_WORDS = 8000;

type Draft = Omit<Role, "id">;

const same = (one: Draft, other: Draft) =>
  one.name === other.name && one.words === other.words && one.mode === other.mode;

const NEW = "";
/** Begun and not saved, by role. A click beside the dialog must not cost anybody a text that was thought about. */
const drafts: Map<string, Draft> = new Map(takesAlong("roles", () => [...drafts]));

/** The select cannot hold an empty value. */
const NO_MODE = "\n";
const modes = [
  { value: NO_MODE, label: text.roles.modeNone },
  ...allModes.map((mode) => ({ value: mode, label: modeNames[mode] })),
];

interface RoleDialogProps {
  open: boolean;
  /** Without one a new role is written. */
  role?: Role;
  onClose(): void;
  onSaved?(role: Role): void;
}

export function RoleDialog({ open, role, onClose, onSaved }: RoleDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title={role?.name ?? text.roles.add} roomy>
      <Writing key={role?.id ?? NEW} role={role} onClose={onClose} onSaved={onSaved} />
    </Dialog>
  );
}

function Writing({ role, onClose, onSaved }: Omit<RoleDialogProps, "open">) {
  const key = role?.id ?? NEW;
  const kept: Draft = role ? { name: role.name, words: role.words, mode: role.mode } : { name: "", words: "" };
  const [draft, setDraft] = useState(() => drafts.get(key) ?? kept);
  const [found, setFound] = useState(() => drafts.has(key));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const words = text.roles;

  const edit = (change: Partial<Draft>) => {
    const next = { ...draft, ...change };
    setDraft(next);
    if (same(next, kept)) drafts.delete(key);
    else drafts.set(key, next);
  };
  const forget = () => {
    drafts.delete(key);
    setDraft(kept);
    setFound(false);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    // This dialog also opens over the form of a new chat, and React would tell that form to begin the chat.
    event.stopPropagation();
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    const { name, words, mode } = draft;
    const next = { name: name.trim(), words: words.trim(), mode };
    try {
      const saved = await (role ? keepRole({ id: role.id, ...next }) : addRole(next));
      drafts.delete(key);
      putRole(saved);
      onSaved?.(saved);
      onClose();
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  return (
    <form data-kept onSubmit={save} className="flex flex-col gap-4">
      {found ? (
        <p className="flex flex-wrap items-center gap-x-3 rounded-lg bg-raised py-1 ps-3 pe-1 text-small text-soft-foreground">
          <span className="min-w-0 flex-1">{words.unsaved}</span>
          <Button variant="ghost" size="compact" onClick={forget}>
            {words.asItWas}
          </Button>
        </p>
      ) : null}
      <Field
        label={words.name}
        value={draft.name}
        onChange={(event) => edit({ name: event.target.value })}
        maxLength={LONGEST_NAME}
        autoComplete="off"
        autoFocus={!role}
      />
      <Area
        label={words.words}
        hint={words.wordsHint}
        rows={10}
        value={draft.words}
        onChange={(event) => edit({ words: event.target.value })}
        maxLength={LONGEST_WORDS}
      />
      <div className="flex flex-col gap-1.5">
        <p aria-hidden="true" className="text-small font-medium text-soft-foreground">
          {words.mode}
        </p>
        <Select
          label={words.mode}
          value={draft.mode ?? NO_MODE}
          options={modes}
          onChange={(mode) => edit({ mode: mode === NO_MODE ? undefined : (mode as Mode) })}
        />
      </div>
      {problem ? (
        <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="submit" variant="primary" disabled={busy || !draft.name.trim() || !draft.words.trim()}>
          {text.common.save}
        </Button>
        {role ? <Remove role={role} onGone={onClose} /> : null}
      </div>
    </form>
  );
}

/** Asks only when somebody plays it. Otherwise there is a way back in the notice. */
function Remove({ role, onGone }: { role: Role; onGone(): void }) {
  const [asking, setAsking] = useState(false);
  const players = useData(
    ({ chats }) => chats.flatMap(({ members }) => members).filter((member) => member.role === role.id).length,
  );

  const remove = async () => {
    await dropRole(role.id);
    drafts.delete(role.id);
    data.set({ ...data.get(), roles: data.get().roles.filter(({ id }) => id !== role.id) });
    onGone();
  };
  const removeUnplayed = async () => {
    try {
      await remove();
      showNotice(text.roles.removed(role.name), { label: text.actions.undo, run: () => void bringBack(role) });
    } catch (error) {
      showNotice(text.roles.failed(problemText(error)));
    }
  };

  return (
    <>
      <Button variant="ghost" className="text-danger" onClick={() => (players > 0 ? setAsking(true) : void removeUnplayed())}>
        <Trash2 />
        {text.roles.remove}
      </Button>
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={text.roles.removeTitle(role.name)}
        text={text.roles.removeText(players)}
        action={text.roles.removeAction}
        onConfirm={remove}
      />
    </>
  );
}

async function bringBack(role: Role) {
  hideNotice();
  try {
    putRole(await keepRole(role));
  } catch (error) {
    showNotice(text.actions.failed(problemText(error)));
  }
}
