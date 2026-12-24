import { Check, ChevronRight, Circle, CircleDot } from "lucide-react";
import { useState } from "react";
import type { Plan as PlanOfProject } from "@/api/types";
import { cn } from "@/lib/cn";
import { Nothing } from "@/overview/block";
import { shownLine } from "@/overview/lines";
import { Mark, Row } from "@/overview/row";
import { text } from "@/text";

/** So many steps ahead are enough to know where it goes. */
const AHEAD = 3;

/** How far the plan is: a piece of the bar for every step, and the words of those that are left. */
export function Plan({ plan }: { plan: PlanOfProject | undefined }) {
  const [showsDone, setShowsDone] = useState(false);
  const [showsAll, setShowsAll] = useState(false);
  if (!plan) return <Nothing>{text.overview.planNone}</Nothing>;
  const words = text.overview;
  const done = plan.steps.filter((step) => step.done);
  const left = plan.steps.filter((step) => !step.done);
  // One single step is never hidden: the way to it would take as much room as the step itself.
  const ahead = showsAll || left.length <= AHEAD + 1 ? left : left.slice(0, AHEAD);
  return (
    <div className="ps-6">
      <p className="text-small font-medium wrap-anywhere">{shownLine(plan.title)}</p>
      <div role="img" aria-label={words.planDone(plan.percent)} className="mt-2 mb-1.5 flex gap-0.5">
        {plan.steps.map((step, place) => (
          <span
            key={place}
            title={shownLine(step.text)}
            className={cn("h-1.5 flex-1 first:rounded-s-full last:rounded-e-full", step.done ? "bg-primary" : "bg-track")}
          />
        ))}
      </div>
      <div className="-ms-6">
        {done.length > 0 ? (
          <Toggle isOpen={showsDone} onClick={() => setShowsDone(!showsDone)}>
            {words.stepsDone(done.length)}
          </Toggle>
        ) : null}
        {showsDone ? (
          <ul aria-label={words.stepDone}>
            {done.map((step, place) => (
              <Row key={place} mark={<Check className="text-success" />} isAlive={false}>
                <p className="text-muted-foreground wrap-anywhere">{shownLine(step.text)}</p>
              </Row>
            ))}
          </ul>
        ) : null}
        <ul aria-label={words.stepLeft}>
          {ahead.map((step, place) => (
            <Row
              key={place}
              mark={place === 0 ? <CircleDot className="text-foreground" /> : <Circle className="text-muted-foreground" />}
              isAlive={false}
            >
              <p className={cn("wrap-anywhere", place > 0 && "text-soft-foreground")}>{shownLine(step.text)}</p>
            </Row>
          ))}
        </ul>
        {left.length > AHEAD + 1 ? (
          <Toggle isOpen={showsAll} onClick={() => setShowsAll(!showsAll)}>
            {showsAll ? words.less : words.stepsMore(left.length - AHEAD)}
          </Toggle>
        ) : null}
      </div>
    </div>
  );
}

interface ToggleProps {
  isOpen: boolean;
  onClick(): void;
  children: string;
}

/** A quiet line that has more behind it. */
export function Toggle({ isOpen, onClick, children }: ToggleProps) {
  return (
    <button
      type="button"
      aria-expanded={isOpen}
      onClick={onClick}
      className="-mx-2 flex w-[calc(100%+1rem)] gap-2 rounded-md px-2 py-1 text-start text-small text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground pointer-coarse:py-3.25"
    >
      <Mark>
        <ChevronRight aria-hidden="true" className={cn("transition-transform duration-150", isOpen && "rotate-90")} />
      </Mark>
      {children}
    </button>
  );
}
