import { ChevronRight, Plus, Sparkles } from "lucide-react";
import { useId, useState } from "react";
import { thinkOfRoles } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Role, Sketch } from "@/api/types";
import { modeIcons } from "@/components/mode-button";
import { Button } from "@/components/ui/button";
import { useData } from "@/state/data";
import { ready } from "@/together/ready";
import { RoleDialog } from "@/together/role-dialog";
import { gistOf } from "@/together/roles";
import { modeShortNames, text } from "@/text";

/** What the dialog is about: a part that is there, one to take, or neither for a new one. */
interface Shown {
  role?: Role;
  sketch?: Sketch;
}

/** All parts there are and some to take, for the page of the settings. */
export function RolesSettings() {
  const roles = useData((data) => data.roles);
  const [isOpen, setIsOpen] = useState(false);
  // The words stay while the dialog fades away.
  const [shown, setShown] = useState<Shown>({});
  const show = (what: Shown) => {
    setShown(what);
    setIsOpen(true);
  };
  return (
    <>
      <p className="text-small text-muted-foreground">{text.roles.lead}</p>
      {roles.length > 0 ? (
        <ul aria-label={text.roles.title} className="divide-y rounded-xl border bg-card">
          {roles.map((role) => (
            <li key={role.id}>
              <RoleLine role={role} onOpen={() => show({ role })} />
            </li>
          ))}
        </ul>
      ) : null}
      <Button className="self-start" onClick={() => show({})}>
        <Plus />
        {text.roles.add}
      </Button>
      <Ready onOpen={(sketch) => show({ sketch })} />
      <RoleDialog open={isOpen} {...shown} onClose={() => setIsOpen(false)} />
    </>
  );
}

/** What a model has thought of. It stays until the page is closed, however often somebody comes here. */
let ideas: Sketch[] = [];

/** Parts to take: some that everybody finds here, and some for what this person does. One that was taken is in the list above. */
function Ready({ onOpen }: { onOpen(sketch: Sketch): void }) {
  const words = text.roles;
  const name = useId();
  const names = useData(({ roles }) => roles.map(({ name }) => name).join("\n")).split("\n");
  const [own, setOwn] = useState(ideas);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const think = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      ideas = await thinkOfRoles();
      setOwn(ideas);
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };
  const isLeft = (sketch: Sketch) => !names.includes(sketch.name);
  const thought = own.filter(isLeft);
  const all = [...thought, ...ready.filter((sketch) => isLeft(sketch) && !thought.some(({ name }) => name === sketch.name))];

  return (
    <section aria-labelledby={name} className="mt-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-60 flex-1">
          <h3 id={name} className="font-medium">
            {words.ready}
          </h3>
          <p className="mt-0.5 max-w-read text-small text-pretty text-muted-foreground">{words.readyHint}</p>
        </div>
        <Button disabled={busy} onClick={() => void think()}>
          <Sparkles className={busy ? "animate-pulse motion-reduce:animate-none" : undefined} />
          {busy ? words.thinking : words.think}
        </Button>
      </div>
      <p role="status" className={problem ? "text-small text-danger" : "sr-only"}>
        {problem ?? (own.length > 0 && !busy ? words.thought(own.length) : undefined)}
      </p>
      {all.length > 0 ? (
        <ul aria-labelledby={name} className="divide-y rounded-xl border bg-card">
          {all.map((sketch) => (
            <li key={sketch.name}>
              <RoleLine role={sketch} isToTake onOpen={() => onOpen(sketch)} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function RoleLine({ role, isToTake, onOpen }: { role: Sketch; isToTake?: boolean; onOpen(): void }) {
  const Icon = role.mode && modeIcons[role.mode];
  const End = isToTake ? Plus : ChevronRight;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 px-4 py-3 text-start transition-colors duration-150 hover:bg-hover"
    >
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 font-medium">
          <span className="truncate">{role.name}</span>
          {role.why ? <Sparkles aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" /> : null}
        </span>
        <span className="mt-0.5 block truncate text-small text-muted-foreground">{role.why ?? gistOf(role.words)}</span>
      </span>
      {role.mode && Icon ? (
        <span className="flex shrink-0 items-center gap-1.5 text-small text-muted-foreground">
          <Icon className="size-4" />
          <span className="max-sm:sr-only">{modeShortNames[role.mode]}</span>
        </span>
      ) : null}
      <End className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
