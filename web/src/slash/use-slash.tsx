import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import type { Provider, Skill } from "@/api/types";
import { typeInto } from "@/lib/type-into";
import { useChoice } from "@/lib/use-choice";
import { callOf, findSkills, knows, lettersAt, NAME_AND_SPACE } from "@/slash/find";
import { useSkills } from "@/slash/shelf";
import { SlashList } from "@/slash/slash-list";

interface SlashOptions {
  /** The id of the field. */
  id: string;
  projectId: string | undefined;
  /** The programs of those who are here. What none of them knows is not offered. */
  providers: Provider[];
  value: string;
  write(text: string): void;
}

export interface Slash {
  /** For the field. */
  field: {
    /** True when a key belonged to the list. */
    onKey(event: KeyboardEvent<HTMLTextAreaElement>): boolean;
    onBlur(): void;
    ghost?: string;
  } & Record<`aria-${string}`, string | undefined>;
  /** Over the field, while a name is being typed. It needs something `relative` around it. */
  list: ReactNode;
  isOpen: boolean;
  /** The words have changed, and the cursor stands there. */
  follow(text: string, cursor: number | undefined): void;
  /** Opens the list, or takes the slash away again. */
  toggle(): void;
  /** What the message calls, as far as it is known. */
  skill: Skill | undefined;
  /** The same for other words. */
  skillIn(words: string): Skill | undefined;
}

/** A slash at the beginning of a message opens a list of what can be called. */
export function useSlash({ id, projectId, providers, value, write }: SlashOptions): Slash {
  const [letters, setLetters] = useState<string>();
  // Escape leaves the slash and closes the list until another message begins.
  const [isClosed, setClosed] = useState(false);
  // Whoever types faster than the list comes has pressed Enter for the first one in it, and not to send half a name.
  const [isTakenBlind, setTakenBlind] = useState(false);
  const call = callOf(value);
  const shelf = useSkills(projectId, letters !== undefined || call !== undefined);

  const here = [...new Set(providers)].toSorted().join();
  const usable = useMemo(
    () => shelf.skills.filter((skill) => !here || here.split(",").some((one) => knows(skill, one as Provider))),
    [shelf.skills, here],
  );
  const found = useMemo(() => findSkills(usable, letters ?? ""), [usable, letters]);
  const isOpen = letters !== undefined && !isClosed && projectId !== undefined;
  const skillIn = (words: string) => {
    const name = callOf(words)?.name;
    return usable.find((skill) => skill.name === name);
  };
  const skill = skillIn(value);

  const field = () => document.getElementById(id) as HTMLTextAreaElement | null;
  const take = ({ name }: Skill) => {
    const box = field();
    const before = NAME_AND_SPACE.exec(value)?.[0].length ?? 0;
    if (box) typeInto(box, `/${name} `, { from: 0, to: before }, write);
    setLetters(undefined);
  };
  const choice = useChoice(found.length, (place) => take(found[place]!));
  useEffect(() => {
    if (!isTakenBlind || shelf.isLoading) return;
    setTakenBlind(false);
    if (isOpen && found[0]) take(found[0]);
  }, [isTakenBlind, shelf.isLoading]);

  const follow = (text: string, cursor = text.length) => {
    if (!text.startsWith("/")) setClosed(false);
    const next = lettersAt(text, cursor);
    if (next !== letters) choice.reset();
    setLetters(next);
    setTakenBlind(false);
  };

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const { key, shiftKey, metaKey, ctrlKey, altKey, nativeEvent } = event;
    if (!isOpen || nativeEvent.isComposing || metaKey || ctrlKey || altKey) return false;
    const takes = (key === "Enter" || key === "Tab") && !shiftKey;
    if (key === "Escape") setClosed(true);
    else if (takes && found.length > 0) take(found[choice.active]!);
    else if (takes && shelf.isLoading) setTakenBlind(true);
    else {
      choice.field.onKeyDown(event);
      return event.defaultPrevented;
    }
    event.preventDefault();
    return true;
  };

  const ghost = skill?.hint && value === `/${skill.name} ` ? skill.hint : undefined;
  const { "aria-controls": list, "aria-activedescendant": active } = choice.field;
  return {
    field: {
      onKey,
      onBlur: () => setLetters(undefined),
      ghost,
      ...(isOpen && {
        "aria-haspopup": "listbox",
        "aria-autocomplete": "list",
        "aria-controls": list,
        "aria-activedescendant": active,
      }),
    },
    list: isOpen ? (
      <SlashList
        skills={found}
        letters={letters}
        choice={choice}
        onTake={take}
        isLoading={shelf.isLoading}
        problem={shelf.problem}
        onRetry={shelf.again}
        isMixed={here.includes(",")}
      />
    ) : null,
    isOpen,
    follow,
    toggle() {
      const box = field();
      if (!box) return;
      setClosed(false);
      const isBegun = value.startsWith("/");
      typeInto(box, isBegun ? "" : "/", { from: 0, to: isBegun ? value.length : 0 }, write);
    },
    skill,
    skillIn,
  };
}
