import { type FormEvent, useEffect, useState } from "react";
import { addSkill } from "@/api/calls";
import { problemText } from "@/api/request";
import type { OpenedSkill, Provider } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { linesOf } from "@/library/desk";
import { programsOf } from "@/library/find";
import { GrowingArea } from "@/library/growing-area";
import { partsOf, withValue } from "@/library/head";
import { putOpened, useSkill } from "@/library/shelf";
import { providerNames, text } from "@/text";

interface NewSkillDialogProps {
  open: boolean;
  /** The id of the one that is copied. Without it the skill is a new one. */
  of?: string;
  onClose(): void;
  onAdded(id: string): void;
}

export function NewSkillDialog({ open, of, onClose, onAdded }: NewSkillDialogProps) {
  // The words stay while the dialog fades away: by then the address has forgotten what it was about.
  const [kept, setKept] = useState(of);
  useEffect(() => {
    if (open) setKept(of);
  }, [open, of]);
  const id = open ? of : kept;
  const words = text.library;
  if (id !== undefined) return <CopyDialog key={id} open={open} id={id} onClose={onClose} onAdded={onAdded} />;
  return (
    <Dialog open={open} onClose={onClose} title={words.add}>
      <Form onAdded={onAdded} />
    </Dialog>
  );
}

function CopyDialog({ open, id, onClose, onAdded }: NewSkillDialogProps & { id: string }) {
  const { opened, problem } = useSkill(id);
  const words = text.library;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={opened ? words.copyOf(opened.skill.name) : words.duplicate}
      description={opened && opened.files.length > 1 ? words.copyText : undefined}
    >
      {opened ? (
        <Form of={opened} onAdded={onAdded} />
      ) : problem !== undefined ? (
        <p role="alert" className="text-small text-danger">
          {problem}
        </p>
      ) : (
        <SkeletonRows count={2} className="h-20 rounded-lg" />
      )}
    </Dialog>
  );
}

const programs = Object.keys(providerNames) as Provider[];

function Form({ of, onAdded }: { of?: OpenedSkill; onAdded(id: string): void }) {
  const [name, setName] = useState(of ? `${of.skill.name}-2` : "");
  const [description, setDescription] = useState(of ? (partsOf(linesOf(of.text)).description ?? "") : "");
  const [knows, setKnows] = useState(of && !of.skill.command ? programsOf(of.skill) : programs);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const words = text.library;

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    const own = { name: name.trim(), description: description.trim(), programs: knows };
    try {
      const copied = of && withValue(withValue(linesOf(of.text), "description", own.description), "name", own.name);
      const added = await addSkill({ ...own, text: copied });
      putOpened(added);
      onAdded(added.skill.id);
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={add} className="flex flex-col gap-4">
      <Field
        label={words.name}
        hint={words.addNameHint}
        value={name}
        onChange={(event) => setName(event.target.value)}
        autoFocus
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
      />
      <div className="flex flex-col gap-1.5">
        <GrowingArea label={words.description} value={description} onChange={setDescription} className="min-h-20 text-field" />
        <p className="text-small text-muted-foreground">{words.addDescriptionHint}</p>
      </div>
      <fieldset>
        <legend className="text-small font-medium text-soft-foreground">{words.knows}</legend>
        <ul className="divide-y">
          {programs.map((program) => (
            <li key={program} className="flex items-center gap-3">
              <ProviderMark provider={program} />
              <Switch
                label={providerNames[program]}
                on={knows.includes(program)}
                onChange={(on) => setKnows(on ? [...knows, program] : knows.filter((one) => one !== program))}
              />
            </li>
          ))}
        </ul>
      </fieldset>
      {problem ? (
        <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {problem}
        </p>
      ) : null}
      <Button type="submit" variant="primary" disabled={busy || !name.trim() || !description.trim()} className="md:self-start">
        {busy ? words.adding : words.addAction}
      </Button>
    </form>
  );
}
