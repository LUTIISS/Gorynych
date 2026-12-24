import { useEffect } from "react";
import { openSkill, readLibrary, readSkillFile, readVersion, saveSkill } from "@/api/calls";
import type { Kept, KeptFile, Library, OldVersion, OpenedSkill, SkillPage } from "@/api/types";
import { useWhileSeen } from "@/lib/hooks";
import { onThisMac } from "@/lib/link";
import { useData } from "@/state/data";
import { isLeaving, takesAlong } from "@/state/luggage";
import { createShelves } from "@/state/shelves";
import { useStore } from "@/state/store";
import { createDesk } from "./desk";

const SECOND = 1000;

/** There is only one library. */
const ALL = "*";

/**
 * An agent may be at work there, and the Mac looks at the folders when it is asked. That takes a few hundredths of a second,
 * but from outside the whole list travels through the air every time.
 */
const LOOK_EVERY = (onThisMac() ? 5 : 20) * SECOND;

const library = createShelves<Library>(() => readLibrary(), 0);
const opened = createShelves<OpenedSkill>((key) => {
  const { id, place } = partsOf(key);
  return openSkill(id, place);
}, 0);
/** A version never changes. */
const versions = createShelves<OldVersion>((key) => {
  const { id, place: version } = partsOf(key);
  return readVersion(id, version!);
}, Number.POSITIVE_INFINITY);

/** The sum is a part of the key, so whatever else is in the file now is asked for anew. */
type PageKey = [id: string, place: string | undefined, path: string, sum: string];
const pages = createShelves<SkillPage>((key) => {
  const [id, place, path] = JSON.parse(key) as PageKey;
  return readSkillFile(id, path, place ?? undefined);
}, Number.POSITIVE_INFINITY);

/** Of a skill, and of one of its places when they are apart. No id and no path has a line break in it. */
export const keyOf = (id: string, place?: string) => (place === undefined ? id : `${id}\n${place}`);
const partsOf = (key: string) => {
  const [id = "", place] = key.split("\n");
  return { id, place };
};

/** Everything there is. An agent or an editor may change it at any moment, so it is looked at again and again. */
export function useLibrary() {
  const asOf = useData((data) => data.libraryAsOf);
  const { value, isLoading, problem } = library.useOne(ALL, false);
  useWhileSeen(() => void library.load(ALL, true), LOOK_EVERY, asOf);
  return { ...value, isLoading, problem, again: () => void library.load(ALL, true) };
}

/** For whoever only looks for one of them: asked for once, when that begins. */
export const useKnownSkills = (wanted: boolean) => library.useOne(ALL, wanted).value?.skills;

/** Whether what is open is still what the list says. */
const stampOf = ({ changedAt, versions, apart, gone, places }: Kept) =>
  JSON.stringify([changedAt, versions, apart, gone, places]);

/** One of them with its text and its history. `place` is one of its copies. */
export function useSkill(id: string, place?: string) {
  const key = keyOf(id, place);
  const { value, isLoading, problem } = opened.useOne(key, false);
  const listed = library.useOne(ALL, false).value?.skills.find((skill) => skill.id === id);
  const news = listed && stampOf(listed);
  useEffect(() => {
    const held = value?.skill;
    if (!held || (news !== undefined && news !== stampOf(held))) void opened.load(key, true);
    // Only when there is something new: what has just been read may be newer than the list.
  }, [key, news]);
  return { opened: value, isLoading, problem, again: () => void opened.load(key, true) };
}

export const useVersion = (id: string, version: string) => {
  const key = keyOf(id, version);
  return { ...versions.useOne(key), again: () => void versions.load(key, true) };
};

/** What is in one of the other files. */
export const useSkillFile = (id: string, place: string | undefined, { path, sum }: KeptFile) => {
  const key = JSON.stringify([id, place, path, sum] satisfies PageKey);
  return { ...pages.useOne(key), again: () => void pages.load(key, true) };
};

/** The answer to a change says how the skill is now, so nobody has to ask again. */
export function putOpened(now: OpenedSkill, place?: string) {
  const { skill } = now;
  opened.put(keyOf(skill.id, place), now);
  library.change(ALL, (held) => ({ ...held, skills: [...held.skills.filter(({ id }) => id !== skill.id), skill] }));
}

const asGone = (skill: Kept): Kept => ({ ...skill, gone: true, apart: false, places: [] });

/** It is on its way out, and the page need not wait for the Mac to say the same. */
export function putGone(id: string) {
  opened.change(id, (held) => ({ ...held, skill: asGone(held.skill) }));
  library.change(ALL, (held) => ({
    ...held,
    skills: held.skills.map((skill) => (skill.id === id ? asGone(skill) : skill)),
  }));
}

export const desk = createDesk({
  save(key, change) {
    const { id, place } = partsOf(key);
    return saveSkill(id, { ...change, place });
  },
  saved: (key, now) => putOpened(now, partsOf(key).place),
  changed: (key) => void opened.load(key, true),
});

export const useDraft = (key: string) => useStore(desk.drafts, (drafts) => drafts[key]);

/** Everything that is written and not saved, by the key of its skill. */
export const useDrafts = () => useStore(desk.drafts, (drafts) => drafts);
export const hasDraft = (drafts: ReturnType<typeof useDrafts>, id: string) =>
  Object.keys(drafts).some((key) => partsOf(key).id === id);

/** The copy of a skill that somebody was writing in. Undefined is the main one, and also when nobody was. */
export const draftedPlace = (id: string): string | undefined =>
  Object.keys(desk.drafts.get()).map(partsOf).find((parts) => parts.id === id)?.place;

/** What the drafts belong to, for whoever walks out of the library. */
export function unsavedSkills(): Kept[] {
  const drafts = desk.drafts.get();
  return (library.get(ALL).value?.skills ?? []).filter(({ id }) => hasDraft(drafts, id));
}

/** They live as long as the page does, so whoever closes it is asked by the browser. */
function askFirst(event: BeforeUnloadEvent) {
  if (isLeaving()) return;
  event.preventDefault();
  // Older browsers listen only to this.
  event.returnValue = true;
}
desk.drafts.subscribe(() => {
  if (Object.keys(desk.drafts.get()).length > 0) window.addEventListener("beforeunload", askFirst);
  else window.removeEventListener("beforeunload", askFirst);
});

const begun = takesAlong("skills", () => desk.drafts.get()) ?? {};
for (const [key, draft] of Object.entries(begun)) desk.put(key, draft);
