import type { MouseEvent, ReactNode } from "react";
import type { Skill } from "@/api/types";
import { Marked } from "@/components/marked";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { useChoice } from "@/lib/use-choice";
import { marksOf } from "@/lib/words";
import { origins } from "@/slash/find";
import { text } from "@/text";

interface SlashListProps {
  skills: Skill[];
  /** What has been typed of a name. With letters the best comes first, whatever shelf it is from. */
  letters: string;
  choice: ReturnType<typeof useChoice>;
  onTake(skill: Skill): void;
  isLoading: boolean;
  problem?: string;
  onRetry(): void;
  /** Somebody here knows less than the others, so it is shown who knows what. */
  isMixed: boolean;
}

/** The field keeps the focus, whatever is pressed in the list. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/** What can be called, over the field. The focus stays in the field, and the arrows move the choice here. */
export function SlashList({ skills, letters, choice, onTake, isLoading, problem, onRetry, isMixed }: SlashListProps) {
  const words = text.slash;
  const row = (skill: Skill) => {
    const place = skills.indexOf(skill);
    return (
      <li
        key={skill.name}
        {...choice.option(place)}
        onClick={() => onTake(skill)}
        className={cn(
          "flex min-h-control cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 text-small",
          choice.active === place && "bg-hover",
        )}
      >
        <SkillLine skill={skill} letters={letters} side={letters ? words.from[skill.from] : undefined} />
        {isMixed && skill.only.length > 0
          ? skill.only.map((provider) => <ProviderMark key={provider} provider={provider} className="size-3.5" />)
          : null}
      </li>
    );
  };
  return (
    <div
      onMouseDown={keepFocus}
      className="absolute inset-x-0 bottom-full z-20 mb-2 flex max-h-slash animate-pop-in flex-col overflow-hidden rounded-2xl border bg-card shadow-soft"
    >
      <ul
        {...choice.list}
        aria-label={words.title}
        // The field leads it, but whoever has only the Tab key has to be able to scroll it.
        tabIndex={0}
        className={cn("scroller quiet-scrollbar min-h-0 flex-1 p-1.5", skills.length === 0 && "hidden")}
      >
        {letters
          ? skills.map(row)
          : origins.map((from) => (
              <Shelf key={from} label={words.from[from]}>
                {skills.filter((skill) => skill.from === from).map(row)}
              </Shelf>
            ))}
      </ul>
      {isLoading ? (
        <p role="status" className="flex shrink-0 items-center gap-2 px-4 py-2 text-small text-muted-foreground not-first:border-t">
          <span className="size-1.5 shrink-0 animate-breathe rounded-full bg-current" />
          {words.loading(skills.length > 0)}
        </p>
      ) : problem !== undefined ? (
        <div className="flex shrink-0 items-center gap-2 py-1 ps-4 pe-1.5 text-small text-soft-foreground not-first:border-t">
          <p role="alert" className="min-w-0 flex-1">
            {words.failed(problem)}
          </p>
          <Button variant="ghost" size="compact" onClick={onRetry}>
            {text.common.retry}
          </Button>
        </div>
      ) : skills.length === 0 ? (
        <p role="status" className="px-4 py-3 text-small text-muted-foreground">
          {words.nothing}
        </p>
      ) : (
        <p role="status" className="sr-only">
          {words.found(skills.length)}
        </p>
      )}
    </div>
  );
}

function Shelf({ label, children }: { label: string; children: ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <li role="none">
      <p aria-hidden="true" className="px-2.5 pt-2 pb-1 text-label font-medium tracking-label text-muted-foreground uppercase">
        {label}
      </p>
      <ul role="group" aria-label={label}>
        {children}
      </ul>
    </li>
  );
}

/** The name, what can be written after it, and one line about what it does. On a phone the line goes below. */
function SkillLine({ skill, letters = "", side }: { skill: Skill; letters?: string; side?: string }) {
  const { name, hint, description } = skill;
  return (
    <span className="flex min-w-0 flex-1 gap-x-4 max-md:flex-col md:items-baseline">
      <span className="flex min-w-0 shrink-0 items-baseline gap-1.5 md:w-60">
        <span className="max-w-full shrink-0 truncate font-medium">
          /<Marked text={name} marks={marksOf(name, letters)} />
        </span>
        {hint ? <span className="min-w-0 truncate text-muted-foreground">{hint}</span> : null}
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        <Marked text={description} marks={letters ? marksOf(description, letters) : []} />
      </span>
      {side ? <span className="shrink-0 text-label text-muted-foreground max-md:hidden">{side}</span> : null}
    </span>
  );
}
