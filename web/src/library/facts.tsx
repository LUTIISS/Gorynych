import { ChevronRight, Sparkles, TextCursorInput } from "lucide-react";
import { useId, useState } from "react";
import { useLocation } from "wouter";
import { giveSkill } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Kept, KeptFile, OpenedSkill, Provider } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { sizeText } from "@/lib/size";
import { useSlow } from "@/lib/use-slow";
import { callInChat } from "@/library/actions";
import { programsOf } from "@/library/find";
import { putOpened, useSkillFile } from "@/library/shelf";
import { useBeginChat } from "@/project/begin-chat";
import { useData } from "@/state/data";
import { CodeBlock } from "@/thread/code-block";
import { Markdown } from "@/thread/markdown";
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

/** The other files of a skill: examples, references, small programs. A press shows what is in one. */
export function Files({ opened: { skill, files }, place }: { opened: OpenedSkill; place: string | undefined }) {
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
        <ul id={id} className="ms-2 border-s ps-2 pb-2">
          {others.map((file) => (
            <Beside key={file.path} of={skill.id} place={place} file={file} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

interface BesideProps {
  of: string;
  place: string | undefined;
  file: KeptFile;
}

function Beside({ of, place, file }: BesideProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className="flex min-h-8 w-full min-w-0 items-center gap-3 rounded-md px-2 text-start text-small transition-colors duration-150 hover:bg-hover pointer-coarse:min-h-control"
      >
        <span className="min-w-0 font-mono wrap-anywhere">{file.path}</span>
        <span className="shrink-0 text-muted-foreground tabular-nums">{sizeText(file.size)}</span>
      </button>
      {open ? (
        <div id={id} className="px-2 pt-1 pb-4">
          <Inside of={of} place={place} file={file} />
        </div>
      ) : null}
    </li>
  );
}

/** Of a program its lines, of a text what it says. */
function Inside({ of, place, file }: BesideProps) {
  const { value, isLoading, problem, again } = useSkillFile(of, place, file);
  const isSlow = useSlow(isLoading);
  const words = text.library;
  if (!value) {
    if (problem !== undefined && !isLoading) return <Failure title={words.fileFailed} problem={problem} onRetry={again} />;
    return isSlow ? <SkeletonRows count={2} className="h-16 rounded-lg" /> : null;
  }
  const end = /\.([^./]+)$/.exec(file.path)?.[1]?.toLowerCase();
  return (
    <div className="flex flex-col gap-2">
      {value.text === undefined ? (
        <p className="text-small text-muted-foreground">{words.fileBinary}</p>
      ) : end === "md" ? (
        <div className="rounded-lg border bg-card px-4 py-3.5">
          <Markdown source={value.text} />
        </div>
      ) : (
        <CodeBlock source={value.text.replace(/\n$/, "")} language={end} />
      )}
      {value.cut ? <p className="text-small text-muted-foreground">{words.fileCut}</p> : null}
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
