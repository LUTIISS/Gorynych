import { ChevronRight } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { answerForProject, readTrusted } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Project, Trusted } from "@/api/types";
import { Knob } from "@/components/ui/switch";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { date } from "@/lib/time";
import { Labelled } from "@/settings/parts";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { createShelves } from "@/state/shelves";
import { text } from "@/text";
import { sumUp } from "./brought";
import { Things } from "./things";

/** One answer for all projects. */
const ALL = "all";
const trusted = createShelves<Trusted[]>(readTrusted, 10_000);

/** Which projects may start something by themselves, and the way to take that back. Nothing stands here while there is none. */
export function TrustedProjects() {
  const isReady = useData((data) => data.ready);
  const asOf = useData((data) => data.trustAsOf);
  const projects = useData((data) => data.projects);
  useEffect(() => {
    if (isReady) void trusted.load(ALL, true);
  }, [isReady, asOf]);
  const all = trusted.useOne(ALL, false).value ?? [];
  const rows = projects.flatMap((project) => {
    const one = all.find(({ projectId }) => projectId === project.id);
    return one ? [{ project, one }] : [];
  });
  if (rows.length === 0) return null;
  const words = text.trust;
  return (
    <Labelled label={words.title} hint={words.hint}>
      <ul aria-label={words.title} className="w-full divide-y rounded-xl border bg-card">
        {rows.map(({ project, one }) => (
          <Row key={project.id} project={project} trusted={one} />
        ))}
      </ul>
    </Labelled>
  );
}

function Row({ project, trusted: one }: { project: Project; trusted: Trusted }) {
  const [isOpen, setOpen] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const list = useId();
  const now = useNow();
  const words = text.trust;
  const { state, things, how, at, elsewhere, version } = one;
  const isOn = state === "open";
  const from = how === "person" ? words.how.person(date(at ?? "", now)) : how && words.how[how];
  const facts = [isOn ? from : words.states[state], elsewhere > 0 ? words.elsewhere(elsewhere) : undefined];

  const turn = async (allow: boolean) => {
    setBusy(true);
    try {
      const next = await answerForProject(project.id, version, allow);
      trusted.change(ALL, (all) => all.flatMap((other) => (other.projectId === project.id ? (next ?? []) : [other])));
      if (next && next.version !== version) showNotice(words.moved);
    } catch (error) {
      showNotice(words.failed(problemText(error)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li>
      <div className="flex items-center gap-2 pe-4">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={list}
          disabled={things.length === 0}
          onClick={() => setOpen(!isOpen)}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-xl py-2 ps-4 text-start transition-colors duration-150 hover:enabled:bg-hover"
        >
          <ChevronRight
            aria-hidden="true"
            className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-150", isOpen && "rotate-90", things.length === 0 && "invisible")}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{project.name}</span>
            <span className="block text-small text-pretty text-soft-foreground">{things.length > 0 ? sumUp(things) : words.nothingNow}</span>
            <span className="block text-small text-muted-foreground">{facts.filter(Boolean).join(", ")}</span>
          </span>
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={isOn}
          aria-label={words.switchOf(project.name)}
          disabled={isBusy}
          onClick={() => void turn(!isOn)}
          className="flex size-control shrink-0 items-center justify-center rounded-md disabled:opacity-60"
        >
          <Knob on={isOn} />
        </button>
      </div>
      <div id={list} hidden={!isOpen} className="px-4 pt-1 pb-4">
        {isOpen ? <Things things={things} folder={project.path} /> : null}
      </div>
    </li>
  );
}
