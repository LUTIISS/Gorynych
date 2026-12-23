import { useId } from "react";
import type { Mode, Model } from "@/api/types";
import { Select } from "@/components/ui/select";
import type { Settings } from "@/lib/chats";
import { modeNames, text } from "@/text";

/** The select cannot hold an empty value, and the program's own choice of a model has no name. */
const DEFAULT_MODEL = "default";

const modes = (Object.keys(modeNames) as Mode[]).map((mode) => ({ value: mode, label: modeNames[mode] }));

interface MemberSettingsProps {
  /** Whose they are, for those who listen: there may be several of these on a page. */
  name: string;
  models: Model[];
  value: Settings;
  onChange(value: Settings): void;
  disabled?: boolean;
}

export function MemberSettings({ name, models, value, onChange, disabled }: MemberSettingsProps) {
  const known = models.map(({ id, name: label, hint }) => ({ value: id, label, hint }));
  // A model that has left the list is still in use until another one is chosen.
  const current = value.model && !models.some(({ id }) => id === value.model) ? [{ value: value.model, label: value.model }] : [];
  return (
    <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
      <Labelled label={text.newChat.model}>
        <Select
          label={`${text.newChat.model}: ${name}`}
          value={value.model ?? DEFAULT_MODEL}
          options={[{ value: DEFAULT_MODEL, label: text.newChat.modelDefault }, ...known, ...current]}
          onChange={(model) => onChange({ ...value, model: model === DEFAULT_MODEL ? undefined : model })}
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
