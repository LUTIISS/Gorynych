import type { Check } from "@/api/types";
import { Labelled } from "@/components/ui/labelled";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { text } from "@/text";

/** More are not taken by the core (crates/core/src/core.rs). */
const MOST_ROUNDS = 5;
export const USUAL_ROUNDS = 2;

/** The select cannot hold an empty value. */
const NOBODY = "\n";

const rounds = Array.from({ length: MOST_ROUNDS }, (_, place) => ({
  value: String(place + 1),
  label: text.check.upTo(place + 1),
}));

interface CheckChoiceProps {
  /** Everybody who could check, by whatever they are known here. */
  people: { id: string; name: string }[];
  value: Check | undefined;
  onChange(check: Check | undefined): void;
  disabled?: boolean;
}

/** Who looks at what the others have done, and how often it may go back to them. */
export function CheckChoice({ people, value, onChange, disabled }: CheckChoiceProps) {
  const words = text.check;
  const by = people.find(({ id }) => id === value?.by);
  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
        <Labelled label={words.by}>
          <Select
            label={words.by}
            value={by?.id ?? NOBODY}
            options={[{ value: NOBODY, label: words.nobody }, ...people.map(({ id, name }) => ({ value: id, label: name }))]}
            onChange={(id) => onChange(id === NOBODY ? undefined : { by: id, rounds: value?.rounds ?? USUAL_ROUNDS })}
            disabled={disabled}
          />
        </Labelled>
        {by && value ? (
          <Labelled label={words.howOften}>
            <Select
              label={words.howOften}
              value={String(value.rounds)}
              options={rounds}
              onChange={(next) => onChange({ by: by.id, rounds: Number(next) })}
              disabled={disabled}
            />
          </Labelled>
        ) : null}
      </div>
      <p className="text-small text-muted-foreground">{by && value ? words.does(by.name, value.rounds) : words.about}</p>
    </div>
  );
}

interface ChecksOthersProps {
  on: boolean;
  onChange(on: boolean): void;
}

/** For whoever plays the part of checking: the part alone does nothing by itself, so it is offered right there. */
export function ChecksOthers({ on, onChange }: ChecksOthersProps) {
  return <Switch label={text.check.others} hint={text.check.othersHint} on={on} onChange={onChange} />;
}
