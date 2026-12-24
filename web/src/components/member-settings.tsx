import { useId } from "react";
import type { Mode, Model } from "@/api/types";
import { Select } from "@/components/ui/select";
import type { Settings } from "@/lib/chats";
import { allModes } from "@/lib/modes";
import { modeNames, text } from "@/text";

/** The select cannot hold an empty value. No name of a model has a line break in it. */
const USUAL = "\n";
/** How Claude Code calls its own choice in its list of models. It is the same as choosing nothing. */
const PROGRAMS_OWN = "default";

const modes = allModes.map((mode) => ({ value: mode, label: modeNames[mode] }));

interface MemberSettingsProps {
  /** Whose they are, for those who listen: there may be several of these on a page. */
  name: string;
  models: Model[];
  value: Settings;
  onChange(value: Settings): void;
  disabled?: boolean;
}

export function MemberSettings({ name, models, value, onChange, disabled }: MemberSettingsProps) {
  const known = models
    .filter(({ id }) => id !== PROGRAMS_OWN)
    .map(({ id, name: label, hint }) => ({ value: id, label, hint }));
  const chosen = value.model === PROGRAMS_OWN ? undefined : value.model;
  // A model that has left the list is still in use until another one is chosen.
  const current = chosen && !known.some((option) => option.value === chosen) ? [{ value: chosen, label: chosen }] : [];
  const usual = {
    value: USUAL,
    label: text.newChat.modelDefault,
    hint: models.find(({ id }) => id === PROGRAMS_OWN)?.hint,
  };
  return (
    <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
      <Labelled label={text.newChat.model}>
        <Select
          label={`${text.newChat.model}: ${name}`}
          value={chosen ?? USUAL}
          options={[usual, ...known, ...current]}
          onChange={(model) => onChange({ ...value, model: model === USUAL ? undefined : model })}
          disabled={disabled}
        />
      </Labelled>
      <Labelled label={text.newChat.mode}>
        <Select
          label={`${text.newChat.mode}: ${name}`}
          value={value.mode}
          options={modes}
          onChange={(mode) => onChange({ ...value, mode: mode as Mode })}
          disabled={disabled}
        />
      </Labelled>
    </div>
  );
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex min-w-0 flex-col gap-1">
      <span id={id} className="text-small text-muted-foreground">
        {label}
      </span>
      {children}
    </div>
  );
}
