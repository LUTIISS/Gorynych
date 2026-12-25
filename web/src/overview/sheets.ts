import { useMemo } from "react";
import type { SheetChange } from "@/api/calls";
import { problemText } from "@/api/request";
import { newKey } from "@/lib/key";
import { takesAlong } from "@/state/luggage";
import { hideNotice, showNotice } from "@/state/notice";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";
import { arrived, type Edit, edited, holdsWords, lineOf, renamed, type Sheet } from "./edits";

const NONE: readonly Edit[] = [];

type Edits = Readonly<Record<string, readonly Edit[]>>;

/** Where overviews of one kind come from and where they are kept. */
interface Wires<S extends Sheet> {
  /** For lines that are on their way while the page loads itself anew. */
  luggage: string;
  /** What this page knows, by id. */
  known(): Readonly<Record<string, S>>;
  keep(id: string, sheet: S): void;
  change(id: string, change: SheetChange): Promise<S>;
}

/** What can be done to the lines of one overview. */
export interface Lines {
  id: string;
  /** Is seen at once and goes to the Mac one after another, so the lines keep the order they were written in. */
  edit(change: SheetChange): void;
  /** The words of this line once more. */
  saveAgain(line: string): void;
  /** Lets go of the words that the Mac has not taken. */
  forgetUnsaved(line: string): void;
}

interface Seen<S> {
  /** With everything the person has done to it, also what the Mac has not heard of yet. */
  sheet: S | undefined;
  /** By line: why the words that were typed there are not on the Mac yet. */
  unsaved: Readonly<Record<string, string>>;
}

export interface Sheets<S extends Sheet> {
  linesOf(id: string): Lines;
  useEdited(id: string, known: S | undefined): Seen<S>;
  hear(id: string, ask: () => Promise<S>): Promise<S>;
}

/** Overviews that a model writes on the Mac and the person corrects here. */
export function createSheets<S extends Sheet>({ luggage, known, keep, change: tell }: Wires<S>): Sheets<S> {
  /** By overview, the oldest first. */
  const edits = createStore<Edits>(takesAlong(luggage, (): Edits => edits.get()) ?? {});
  const turns = new Map<string, Promise<void>>();

  const put = (id: string, update: (held: readonly Edit[]) => readonly Edit[]) =>
    edits.set({ ...edits.get(), [id]: update(edits.get()[id] ?? NONE) });

  /**
   * The news come by two ways, and an overview has no number that tells the older one. The stream is in order, an answer may
   * be late, so an answer counts only when the stream has said nothing since the question.
   */
  const hear = async (id: string, ask: () => Promise<S>): Promise<S> => {
    const before = known()[id];
    const answer = await ask();
    if (known()[id] === before) keep(id, answer);
    return answer;
  };

  const begin = (id: string, edit: Edit) => {
    put(id, (held) => [...held.filter(({ key }) => key !== edit.key), edit]);
    turns.set(id, (turns.get(id) ?? Promise.resolve()).then(() => send(id, edit.key)));
  };

  const send = async (id: string, key: string) => {
    // Read only now: the line may have got its real name while this one was waiting for its turn.
    const edit = edits.get()[id]?.find((one) => one.key === key);
    if (!edit) return;
    const drop = (held: readonly Edit[]) => held.filter((one) => one.key !== key);
    try {
      const answer = await hear(id, async () => ({
        ...(await tell(id, edit.change)),
        // The answer to a change does not say that a new one is being written.
        making: known()[id]?.making,
      }));
      const line = edit.change.do === "add" ? arrived(answer[edit.change.list] ?? [], edit) : undefined;
      put(id, (held) => (line ? drop(held).map((one) => renamed(one, key, line.id)) : drop(held)));
    } catch (error) {
      const problem = problemText(error);
      if (holdsWords(edit)) {
        put(id, (held) => held.map((one) => (one.key === key ? { ...one, problem } : one)));
        return;
      }
      put(id, drop);
      const again = () => {
        hideNotice();
        begin(id, edit);
      };
      showNotice(text.overview.notSaved(problem), { label: text.common.retry, run: again });
    }
  };

  return {
    hear,
    linesOf: (id) => ({
      id,
      edit(change) {
        const list = change.do === "add" ? known()[id]?.[change.list] : undefined;
        begin(id, { key: newKey(), change, before: list && new Set(list.map((line) => line.id)) });
      },
      saveAgain(line) {
        for (const edit of edits.get()[id] ?? NONE) {
          if (edit.problem && lineOf(edit) === line) begin(id, { ...edit, problem: undefined });
        }
      },
      forgetUnsaved(line) {
        put(id, (held) => held.filter((edit) => !edit.problem || lineOf(edit) !== line));
      },
    }),
    useEdited(id, known) {
      const own = useStore(edits, (all) => all[id] ?? NONE);
      const sheet = useMemo(() => known && own.reduce<S>(edited, known), [known, own]);
      const unsaved = useMemo(
        () => Object.fromEntries(own.flatMap((edit) => (edit.problem ? [[lineOf(edit), edit.problem]] : []))),
        [own],
      );
      return { sheet, unsaved };
    },
  };
}
