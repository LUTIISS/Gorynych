import { Plus } from "lucide-react";
import { useState } from "react";
import type { Account, Mind, Mode, Provider } from "@/api/types";
import { Labelled } from "@/components/ui/labelled";
import { Select } from "@/components/ui/select";
import type { Settings } from "@/lib/chats";
import { allModes } from "@/lib/modes";
import { MindSelect } from "@/mind/mind-button";
import { subjectOf, useMinds } from "@/mind/subject";
import { useData } from "@/state/data";
import { RoleDialog } from "@/together/role-dialog";
import { gistOf, withMode, withRole } from "@/together/roles";
import { modeNames, text } from "@/text";

/** The select cannot hold an empty value. No id of a role has a line break in it. */
const NOBODY = "\n";

const modes = allModes.map((mode) => ({ value: mode, label: modeNames[mode] }));

interface MemberSettingsProps {
  /** Whose they are, for those who listen: there may be several of these on a page. */
  name: string;
  provider: Provider;
  account: Account | undefined;
  /** Of a member: what its conversation goes on with (api/types.ts). */
  keeps?: Mind;
  value: Settings;
  onChange(value: Settings): void;
  disabled?: boolean;
}

export function MemberSettings({ name, provider, account, keeps, value, onChange, disabled }: MemberSettingsProps) {
  const { model, effort } = value;
  const subject = subjectOf({ id: account?.id ?? provider, name, provider, account, own: { model, effort }, keeps }, useMinds());
  const roles = useData((data) => data.roles);
  const [writing, setWriting] = useState(false);
  const parts = [
    { value: NOBODY, label: text.roles.none },
    ...roles.map(({ id, name: label, words }) => ({ value: id, label, hint: gistOf(words) })),
  ];

  return (
    <div className="@container">
      <div className="grid gap-x-3 gap-y-2 @xs:grid-cols-2 @xl:grid-cols-3">
        <Labelled label={text.roles.label} className="@max-xl:@xs:col-span-2">
          <Select
            label={`${text.roles.label}: ${name}`}
            // One that was thrown away a moment ago is no part any more.
            value={roles.some(({ id }) => id === value.role) ? value.role : NOBODY}
            options={parts}
            onChange={(role) => onChange(withRole(value, roles.find(({ id }) => id === role)))}
            action={{ label: text.roles.add, icon: Plus, run: () => setWriting(true) }}
            disabled={disabled}
          />
        </Labelled>
        <Labelled label={text.mind.title}>
          <MindSelect
            label={`${text.mind.title}: ${name}`}
            subjects={[subject]}
            onChoose={({ [subject.id]: mind }) => onChange({ ...value, model: mind?.model, effort: mind?.effort })}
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
