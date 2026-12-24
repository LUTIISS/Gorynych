import { ChevronRight, Sparkles, TextCursorInput } from "lucide-react";
import { useId, useState } from "react";
import { useLocation } from "wouter";
import { giveSkill } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Kept, OpenedSkill, Provider } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { sizeText } from "@/lib/size";
import { callInChat } from "@/library/actions";
import { programsOf } from "@/library/find";
import { putOpened } from "@/library/shelf";
import { useBeginChat } from "@/project/begin-chat";
import { useData } from "@/state/data";
import { providerNames, text } from "@/text";

const programs = Object.keys(providerNames) as Provider[];

/** Three switches: which of the programs know this skill. */
export function Programs({ opened: { skill } }: { opened: OpenedSkill }) {
  const [wanted, setWanted] = useState<Provider[]>();
  const [problem, setProblem] = useState<string>();
  const project = useData((data) => data.projects.find(({ id }) => id === skill.projectId));
  const known = programsOf(skill);
  const words = text.library;
  const isFixed = skill.command === true || skill.projectId !== undefined;
  const now = wanted ?? known;

  const give = async (program: Provider) => {
    const next = known.includes(program) ? known.filter((one) => one !== program) : [...known, program];
    setWanted(next);
    setProblem(undefined);
    try {
      putOpened(await giveSkill(skill.id, programs.filter((one) => next.includes(one))));
    } catch (error) {
      setProblem(problemText(error));
    }
    setWanted(undefined);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div role="group" aria-label={words.knows} className="flex flex-wrap items-center gap-1.5">
        {programs
          .filter((program) => !isFixed || known.includes(program))
          .map((program) => (
            <Program
              key={program}
              program={program}
              on={now.includes(program)}
              onToggle={isFixed ? undefined : () => void give(program)}
              isBusy={wanted !== undefined}
            />
          ))}
        {isFixed ? (
          <span className="ps-1 text-small text-muted-foreground">
            {skill.command ? words.ofCommand : project ? words.ofProject(project.name) : null}
          </span>
        ) : null}
      </div>
      {problem ? (
        <p role="alert" className="text-small text-danger">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

interface ProgramProps {
  program: Provider;
  on: boolean;
  /** Missing when it cannot be changed here. */
  onToggle?: () => void;
  isBusy: boolean;
}

function Program({ program, on, onToggle, isBusy }: ProgramProps) {
  const look = cn(
    "flex h-8 items-center gap-1.5 rounded-full border px-3 text-small font-medium transition-colors duration-150",
    on ? "bg-raised" : "border-dashed border-input text-muted-foreground",
  );
  const inside = (
    <>
      <ProviderMark provider={program} className={cn(!on && "text-muted-foreground")} />
      {providerNames[program]}
    </>
  );
  if (!onToggle) return <span className={look}>{inside}</span>;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={isBusy}
      onClick={onToggle}
      className="group/switch flex h-control items-center rounded-full"
    >
      <span className={cn(look, "group-hover/switch:border-input")}>{inside}</span>
    </button>
  );
}

/** The other files of a skill. Only the text can be read here, but what lies beside it should be known. */
export function Files({ files }: Pick<OpenedSkill, "files">) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const others = files.filter(({ path }) => path !== "SKILL.md");
  if (others.length === 0) return null;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className="-mx-1.5 flex min-h-control items-center gap-2 rounded-md px-1.5 text-small text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground"
      >
        <ChevronRight className={cn("size-4 transition-transform duration-150", open && "rotate-90")} />
        {text.library.files(others.length)}
      </button>
      {open ? (
        <ul id={id} className="ms-2 flex flex-col gap-1.5 border-s ps-4 pb-2 text-small">
          {others.map(({ path, size }) => (
            <li key={path} className="flex min-w-0 gap-3">
              <span className="min-w-0 font-mono wrap-anywhere">{path}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">{sizeText(size)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** What one comes for besides reading: to have it improved, and to use it. */
export function Doings({ skill }: { skill: Kept }) {
  const [, navigate] = useLocation();
  const begin = useBeginChat();
  const words = text.library;
  const [main] = skill.places;
  if (!main) return null;
  const improve = () => begin({ projectId: skill.projectId, words: words.improveWords(skill.name, main.path) });
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button size="compact" className="px-2.5" onClick={improve}>
        <Sparkles />
        {words.improve}
      </Button>
      <Button size="compact" className="px-2.5" onClick={() => navigate(callInChat(skill))}>
        <TextCursorInput />
        {words.call}
      </Button>
    </div>
  );
}
