import type { SkillChange } from "@/api/calls";
import { Problem, problemText } from "@/api/request";
import type { OpenedSkill } from "@/api/types";
import { createStore, type Store } from "@/state/store";

/** What the machine needs from outside, so that tests can stand in for the Mac. */
export interface Wires {
  save(key: string, change: SkillChange): Promise<OpenedSkill>;
  /** The Mac has written it. */
  saved(key: string, opened: OpenedSkill): void;
  /** Somebody else has changed it: what is there now has to be read. */
  changed(key: string): void;
}

/** Words that are written and not saved. They stay while the person walks around, and go with the page. */
export interface Draft {
  text: string;
  /** The version it was begun from. */
  was: string;
  /** What was changed, in the words of the person. */
  note: string;
  isSaving?: boolean;
  problem?: string;
}

type Shown = Pick<OpenedSkill, "text" | "version">;

/** `changed`: somebody else was there first. `refused` has its reason in the draft. */
export type Outcome = "written" | "changed" | "refused";

export interface Desk {
  drafts: Store<Readonly<Record<string, Draft>>>;
  /** Changes the text that is shown. When it is the same again as on the Mac, there is nothing to be saved. */
  edit(key: string, opened: Shown, change: (text: string) => string): void;
  note(key: string, words: string): void;
  /**
   * With `over` the version of somebody else goes into the history, and this one stands. Undefined when there is nothing to
   * save, or it is being saved already.
   */
  save(key: string, opened: Shown, over?: boolean): Promise<Outcome | undefined>;
  /** Gives back what was dropped, for `put`. */
  drop(key: string): Draft | undefined;
  put(key: string, draft: Draft): void;
  /** The copy it was written in is not there any more. The words go to another one, if there are none yet. */
  move(from: string, to: string): void;
}

/** Fields know only one end of a line. The file gets back the one it had. */
export const linesOf = (text: string) => text.replaceAll("\r\n", "\n");
const asBefore = (text: string, before: string) => (before.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text);

/** Somebody has changed the skill since the draft was begun. */
export const isOld = (draft: Draft | undefined, { version }: Shown): boolean => draft !== undefined && draft.was !== version;

export function createDesk({ save, saved, changed }: Wires): Desk {
  const drafts = createStore<Readonly<Record<string, Draft>>>({});
  const put = (key: string, draft: Draft | undefined) => {
    const { [key]: _before, ...others } = drafts.get();
    drafts.set(draft ? { ...others, [key]: draft } : others);
  };
  const change = (key: string, more: Partial<Draft>) => {
    const draft = drafts.get()[key];
    if (draft) put(key, { ...draft, ...more });
  };

  return {
    drafts,
    put,
    edit(key, opened, by) {
      const draft = drafts.get()[key];
      const text = by(draft?.text ?? linesOf(opened.text));
      const isAsThere = !isOld(draft, opened) && text === linesOf(opened.text);
      put(key, isAsThere ? undefined : { note: "", was: opened.version, ...draft, text, problem: undefined });
    },
    note: (key, note) => change(key, { note }),
    async save(key, opened, over = false) {
      const draft = drafts.get()[key];
      if (!draft || draft.isSaving) return undefined;
      const { text, note } = draft;
      const was = over ? opened.version : draft.was;
      change(key, { isSaving: true, problem: undefined, was });
      try {
        const now = await save(key, { text: asBefore(text, opened.text), was, note: note.trim() || undefined });
        saved(key, now);
        // Whoever has gone on writing meanwhile goes on from the version that was just saved.
        const left = drafts.get()[key];
        const isAll = left === undefined || left.text === text;
        put(key, isAll ? undefined : { text: left.text, was: now.version, note: "" });
        return "written";
      } catch (error) {
        const isChanged = error instanceof Problem && error.code === "changed";
        if (isChanged) changed(key);
        // That is told by the two texts themselves.
        change(key, { isSaving: false, problem: isChanged ? undefined : problemText(error) });
        return isChanged ? "changed" : "refused";
      }
    },
    drop(key) {
      const draft = drafts.get()[key];
      put(key, undefined);
      return draft;
    },
    move(from, to) {
      const { [from]: draft, [to]: known } = drafts.get();
      if (!draft || known) return;
      put(from, undefined);
      put(to, draft);
    },
  };
}
