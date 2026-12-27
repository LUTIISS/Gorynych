import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import type { Provider, Skill } from "@/api/types";
import { typeInto } from "@/lib/type-into";
import { useChoice } from "@/lib/use-choice";
import { type Callable, callOf, findSkills, knows, lettersAt, NAME_AND_SPACE, type Own } from "@/slash/find";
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
  /** What this field can do by itself. One of the person with the same name goes before it. */
  own?: Own[];
}

const NOTHING: Own[] = [];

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
  /** Does what these words call, when that is something for the field and no message. */
  does(words: string): boolean;
}

/** A slash at the beginning of a message opens a list of what can be called. */
export function useSlash({ id, projectId, providers, value, write, own = NOTHING }: SlashOptions): Slash {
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
  const names = own.map(({ name }) => name).join();
  const found = useMemo(() => {
    const its = names.split(",").flatMap((name) => own.filter((one) => one.name === name && !usable.some((skill) => skill.name === name)));
    const listed = its.map(({ name, hint, description }): Callable => ({ name, hint, description, from: "here", only: [] }));
    return findSkills([...usable, ...listed], letters ?? "");
  }, [usable, letters, names]);
  const ownIn = (name: string | undefined) => own.find((one) => one.name === name && !usable.some((skill) => skill.name === name));
  const isOpen = letters !== undefined && !isClosed && projectId !== undefined;
  const skillIn = (words: string) => {
    const name = callOf(words)?.name;
    return usable.find((skill) => skill.name === name);
  };
  const skill = skillIn(value);

  const field = () => document.getElementById(id) as HTMLTextAreaElement | null;
  const take = ({ name }: Callable) => {
    const box = field();
    const before = NAME_AND_SPACE.exec(value)?.[0].length ?? 0;
    const itself = ownIn(name);
    if (itself) {
      if (box) typeInto(box, "", { from: 0, to: before }, write);
      setLetters(undefined);
      return itself.run("");
    }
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
    does(words) {
      const said = callOf(words);
      const itself = ownIn(said?.name);
      if (!said || !itself) return false;
      itself.run(said.rest.trim());
      return true;
    },
  };
}
