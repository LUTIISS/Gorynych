import { type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useLocation } from "wouter";
import type { Kept, Provider } from "@/api/types";
import { FilterBar, type FilterGroup, pick, pickProgram } from "@/components/filters";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useAddress, useWords } from "@/lib/address";
import { useNow } from "@/lib/hooks";
import { findKept, type Order, orders, YOURS } from "@/library/find";
import { hasDraft, useDrafts } from "@/library/shelf";
import { SkillRow } from "@/library/skill-row";
import { skillAddress } from "@/library/where";
import { useData } from "@/state/data";
import { oneOf, setSettings, useSetting } from "@/state/settings";
import { providerNames, text } from "@/text";

const programs = Object.keys(providerNames) as Provider[];
const kinds = ["apart", "gone"] as const;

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
  const kind = kinds.find((one) => one === get("kind"));
  const of = get("of");
  const isNarrowed = program !== undefined || kind !== undefined || of !== undefined;

  const found = useMemo(
    () => findKept(skills, { words, program, of, kind, order }),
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
  }, [program, of, kind, words, isEmpty]);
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
  const groups: FilterGroup[] = [
    pick(word.kind, kind, kinds.map((id) => ({ id, label: word.kinds[id] })), (kind) => set({ kind })),
    pickProgram(program, (program) => set({ program })),
    pick(word.of, of, [{ id: YOURS, label: word.yours }, ...owners.map(({ id, name }) => ({ id, label: name }))], (of) => set({ of })),
    {
      label: word.order,
      isOne: true,
      options: orders.map((id) => ({
        id,
        label: word.orders[id],
        on: id === order,
        press: () => void setSettings({ skillsOrder: id === "name" ? null : id }),
      })),
    },
  ];
  const reset = () => {
    setWords("");
    set({ q: undefined, kind: undefined, program: undefined, of: undefined });
  };
  const kept = window.location.search;

  return (
    <div onKeyDown={onKeyDown} className="flex flex-col">
      <div ref={search} className="sticky top-0 z-1 bg-background pt-3 pb-2">
        <FilterBar groups={groups} field={{ find: word.find, words, onWords: setWords }} />
      </div>
      <p role="status" className="sr-only">
        {words || isNarrowed ? word.count(found.length) : null}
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
