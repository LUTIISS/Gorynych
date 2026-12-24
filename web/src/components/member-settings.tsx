import { Plus } from "lucide-react";
import { useState } from "react";
import type { Mode, Model } from "@/api/types";
import { Labelled } from "@/components/ui/labelled";
import { Select } from "@/components/ui/select";
import type { Settings } from "@/lib/chats";
import { allModes } from "@/lib/modes";
import { useData } from "@/state/data";
import { RoleDialog } from "@/together/role-dialog";
import { gistOf, withMode, withRole } from "@/together/roles";
import { modeNames, text } from "@/text";

/** The select cannot hold an empty value. No name of a model and no id of a role has a line break in it. */
const USUAL = "\n";
/** How Claude Code calls its own choice in its list of models. It is the same as choosing nothing. */
export const PROGRAMS_OWN = "default";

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

  const roles = useData((data) => data.roles);
  const [writing, setWriting] = useState(false);
  const parts = [
    { value: USUAL, label: text.roles.none },
    ...roles.map(({ id, name: label, words }) => ({ value: id, label, hint: gistOf(words) })),
  ];

  return (
    <div className="@container">
      <div className="grid gap-x-3 gap-y-2 @xs:grid-cols-2 @xl:grid-cols-3">
        <Labelled label={text.roles.label} className="@max-xl:@xs:col-span-2">
          <Select
            label={`${text.roles.label}: ${name}`}
            // One that was thrown away a moment ago is no part any more.
            value={roles.some(({ id }) => id === value.role) ? value.role : USUAL}
            options={parts}
            onChange={(role) => onChange(withRole(value, roles.find(({ id }) => id === role)))}
            action={{ label: text.roles.add, icon: Plus, run: () => setWriting(true) }}
            disabled={disabled}
          />
        </Labelled>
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
            onChange={(mode) => onChange(withMode(value, mode as Mode))}
            disabled={disabled}
          />
        </Labelled>
      </div>
      <RoleDialog open={writing} onClose={() => setWriting(false)} onSaved={(role) => onChange(withRole(value, role))} />
    </div>
  );
}
