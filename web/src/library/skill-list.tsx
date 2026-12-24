import { Funnel } from "lucide-react";
import { type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import type { Kept, Provider } from "@/api/types";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { useAddress, useWords } from "@/lib/address";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { findKept, type Order, orders, YOURS } from "@/library/find";
import { hasDraft, useDrafts } from "@/library/shelf";
import { SkillRow } from "@/library/skill-row";
import { skillAddress } from "@/library/where";
import { useData } from "@/state/data";
import { oneOf, setSettings, useSetting } from "@/state/settings";
import { providerNames, text } from "@/text";

const programs = Object.keys(providerNames) as Provider[];
const kinds = ["all", "apart", "gone"] as const;
/** Radix wants a value for every option, and "no matter which" is one of them. */
const ANY = "any";

const readOrder = oneOf<Order>(orders, "name");

interface SkillListProps {
  skills: Kept[];
  /** The one that is open beside the list. */
  open?: string;
  /** The arrows open what they come to. Only where the list stays beside it. */
  isBeside: boolean;
}

/** All skills, narrowed by words and by what the person looks for. The choice stays in the address. */
export function SkillList({ skills, open, isBeside }: SkillListProps) {
  const projects = useData((data) => data.projects);
  const drafts = useDrafts();
  const now = useNow();
  const [, navigate] = useLocation();
  const { get, set } = useAddress();
  const keepWords = useCallback((q: string) => set({ q }), [set]);
  const [words, setWords] = useWords(get("q") ?? "", keepWords);
  const order = useSetting("skillsOrder", readOrder);
  const program = programs.find((one) => one === get("program"));
  const kind = kinds.find((one) => one === get("kind")) ?? "all";
  const of = get("of");
  const isNarrowed = program !== undefined || kind !== "all" || of !== undefined;
  const [isFiltering, setFiltering] = useState(isNarrowed);

  const found = useMemo(
    () => findKept(skills, { words, program, of, kind: kind === "all" ? undefined : kind, order }),
    [skills, words, program, of, kind, order],
  );
  const owners = useMemo(() => projects.filter(({ id }) => skills.some(({ projectId }) => projectId === id)), [projects, skills]);
  const nameOf = ({ projectId }: Kept) =>
    owners.length === 0 ? undefined : projectId ? owners.find(({ id }) => id === projectId)?.name : text.library.yours;

  const list = useRef<HTMLUListElement>(null);
  const search = useRef<HTMLDivElement>(null);
  const isEmpty = found.length === 0;
  // The search stays above the list and covers what lies under it.
  useLayoutEffect(() => {
    list.current?.style.setProperty("--above", `${search.current!.offsetHeight}px`);
  }, [isFiltering, isNarrowed, isEmpty]);
  // Opened from elsewhere it may be far down in the list.
  useEffect(() => {
    list.current?.querySelector("[aria-current=page]")?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const onKeyDown = (event: KeyboardEvent) => {
    // A choice above the list has arrows of its own.
    if (event.defaultPrevented || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    const links = [...(list.current?.querySelectorAll<HTMLAnchorElement>("a") ?? [])];
    const place = links.findIndex((link) => link === document.activeElement);
    // From the field the way down leads to the first one, and from there up again.
    const next = links[event.key === "ArrowDown" ? place + 1 : place - 1];
    if (!next) return;
    event.preventDefault();
    next.focus();
    if (isBeside) navigate(next.getAttribute("href")!, { replace: true });
  };
  const word = text.library;
  const choose = (name: string, usual: string) => (value: string) => set({ [name]: value === usual ? undefined : value });
  const reset = () => {
    setWords("");
    set({ q: undefined, kind: undefined, program: undefined, of: undefined });
  };
  const kept = window.location.search;

  return (
    <div onKeyDown={onKeyDown} className="flex flex-col">
      <div ref={search} role="search" aria-label={text.chats.filters} className="sticky top-0 z-1 flex flex-col gap-2 bg-background pt-3 pb-2">
        <div className="flex gap-1.5">
          <SearchField label={word.find} value={words} onChange={setWords} className="flex-1" />
          <Button
            variant="ghost"
            size="icon"
            aria-label={text.chats.filters}
            title={text.chats.filters}
            aria-expanded={isFiltering}
            onClick={() => setFiltering(!isFiltering)}
            className={cn("[&_svg]:size-4", isNarrowed && "bg-selected text-foreground")}
          >
            <Funnel />
          </Button>
        </div>
        {isFiltering ? (
          <div className="grid grid-cols-2 gap-1.5">
            <Select
              label={word.kind}
              value={kind}
              options={kinds.map((value) => ({ value, label: word.kinds[value] }))}
              onChange={choose("kind", "all")}
            />
            <Select
              label={word.program}
              value={program ?? ANY}
              options={[
                { value: ANY, label: word.anyProgram },
                ...programs.map((value) => ({ value, label: providerNames[value] })),
              ]}
              onChange={choose("program", ANY)}
            />
            <Select
              label={word.of}
              value={of ?? ANY}
              options={[
                { value: ANY, label: word.ofAll },
                { value: YOURS, label: word.yours },
                ...owners.map(({ id, name }) => ({ value: id, label: name })),
              ]}
              onChange={choose("of", ANY)}
            />
            <Select
              label={word.order}
              value={order}
              options={orders.map((value) => ({ value, label: word.orders[value] }))}
              onChange={(value) => void setSettings({ skillsOrder: value === "name" ? null : value })}
            />
          </div>
        ) : null}
        {isNarrowed && !isEmpty ? (
          <div className="flex min-h-control items-center justify-between text-small text-muted-foreground">
            <span>{word.count(found.length)}</span>
            <Button variant="ghost" size="compact" onClick={reset} className="-me-2.5 px-2.5 font-normal">
              {text.chats.reset}
            </Button>
          </div>
        ) : null}
      </div>
      <p role="status" className="sr-only">
        {words ? word.count(found.length) : null}
      </p>
      {!isEmpty ? (
        <ul ref={list} aria-label={word.title} className="-mx-2.5 flex flex-col gap-0.5">
          {found.map((skill) => (
            <li key={skill.id}>
              <SkillRow
                skill={skill}
                of={nameOf(skill)}
                href={`${skillAddress(skill.id)}${kept}`}
                isOpen={skill.id === open}
                isUnsaved={hasDraft(drafts, skill.id)}
                words={words}
                now={now}
              />
            </li>
          ))}
        </ul>
      ) : (
        <Message
          title={text.chats.nothing}
          action={<Button onClick={reset}>{text.chats.reset}</Button>}
          className="pt-3"
        />
      )}
    </div>
  );
}
