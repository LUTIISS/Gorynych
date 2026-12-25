import { BookOpen, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import type { Skill } from "@/api/types";
import { Marked } from "@/components/marked";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { Labelled } from "@/components/ui/labelled";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { lately } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { marksOf } from "@/lib/words";
import { data, useData } from "@/state/data";
import { findSkills, origins } from "@/slash/find";
import { useSkills } from "@/slash/shelf";
import { text } from "@/text";

/** Everything that can be called with a slash, to read and to look through, for the page of the settings. */
export function SkillsSettings() {
  const projects = useData((data) => data.projects);
  // Read, not followed: the order must not change while somebody chooses.
  const ordered = useMemo(() => lately(projects, data.get().chats), [projects]);
  const [chosen, setChosen] = useState<string>();
  const [letters, setLetters] = useState("");
  const place = useRef<HTMLDivElement>(null);
  const isSeen = useSeen(place);
  const project = projects.find(({ id }) => id === chosen) ?? ordered[0];
  const { skills, isLoading, problem, again } = useSkills(project?.id, isSeen);
  const found = useMemo(() => findSkills(skills, letters.trim().replace(/^\//, "")), [skills, letters]);
  const words = text.slash;

  return (
    <div ref={place} className="flex flex-col gap-4">
      <Link
        href="/skills"
        state={{ fromList: true }}
        className="flex min-h-14 items-center gap-3 rounded-xl border bg-card px-4 py-2.5 transition-colors duration-150 hover:border-input"
      >
        <BookOpen className="size-5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{text.library.open}</span>
          <span className="block text-small text-muted-foreground">{text.library.openHint}</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </Link>
      <p className="text-small text-muted-foreground">
        {words.lead} {words.whereToPut} <Path>~/.claude/skills</Path>, {words.orInProject} <Path>.claude/skills</Path>.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
        <SearchField label={words.search} value={letters} onChange={setLetters} />
        {project && projects.length > 1 ? (
          <Labelled label={text.newChat.project}>
            <Select
              label={text.newChat.project}
              value={project.id}
              options={ordered.map(({ id, name }) => ({ value: id, label: name }))}
              onChange={setChosen}
            />
          </Labelled>
        ) : null}
      </div>
      {project ? (
        // The room is there before the list is, so that nothing below runs away when it comes.
        <div className={cn("overflow-hidden rounded-xl border bg-card", skills.length === 0 && isLoading && "min-h-shelf")}>
          {found.length > 0 ? (
            <div
              role="region"
              aria-label={words.title}
              tabIndex={0}
              className="scroller quiet-scrollbar max-h-shelf -outline-offset-2"
            >
              {origins.map((from) => (
                <Shelf key={from} from={from} skills={found.filter((skill) => skill.from === from)} letters={letters} />
              ))}
            </div>
          ) : null}
          {isLoading ? (
            <p role="status" className="flex items-center gap-2 px-4 py-2.5 text-small text-muted-foreground not-first:border-t">
              <span className="size-1.5 shrink-0 animate-breathe rounded-full bg-current" />
              {words.loading(found.length > 0)}
            </p>
          ) : problem !== undefined ? (
            <div className="flex items-center gap-2 py-1.5 ps-4 pe-2 text-small text-soft-foreground not-first:border-t">
              <p role="alert" className="min-w-0 flex-1">
                {words.failed(problem)}
              </p>
              <Button size="compact" onClick={again}>
                {text.common.retry}
              </Button>
            </div>
          ) : found.length === 0 ? (
            <p role="status" className="px-4 py-3 text-small text-muted-foreground">
              {words.nothing}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed px-4 py-3 text-small text-muted-foreground">{words.noProject}</p>
      )}
    </div>
  );
}

function Path({ children }: { children: string }) {
  return <code className="font-mono text-[0.95em] text-soft-foreground">{children}</code>;
}

function Shelf({ from, skills, letters }: { from: Skill["from"]; skills: Skill[]; letters: string }) {
  if (skills.length === 0) return null;
  return (
    <section>
      <h3 className="sticky top-0 border-b bg-card px-4 py-2 text-label font-medium tracking-label text-muted-foreground uppercase">
        {text.slash.from[from]}
      </h3>
      <ul className="divide-y border-b">
        {skills.map(({ name, hint, description, only }) => (
          <li key={name} className="flex flex-col gap-0.5 px-4 py-2.5 text-small">
            <span className="flex min-w-0 items-center gap-2">
              <span className="font-medium">
                /<Marked text={name} marks={marksOf(name, letters)} />
              </span>
              {hint ? <span className="min-w-0 truncate text-muted-foreground">{hint}</span> : null}
              {only.map((provider) => (
                <ProviderMark key={provider} provider={provider} className="ms-auto size-3.5" />
              ))}
            </span>
            <span className="line-clamp-3 text-muted-foreground">
              <Marked text={description} marks={marksOf(description, letters)} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Asking for the list starts a program on the Mac, so it is asked for only when the person has come this far. */
function useSeen(place: React.RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!place.current || seen) return;
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && setSeen(true));
    observer.observe(place.current);
    return () => observer.disconnect();
  }, [place, seen]);
  return seen;
}
