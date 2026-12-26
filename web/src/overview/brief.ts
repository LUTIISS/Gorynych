import { changeBrief, readBrief, readTraces, writeBriefs } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Brief, Chat, Yours } from "@/api/types";
import { useMedia, useWhileSeen, WIDE } from "@/lib/hooks";
import type { Status } from "@/lib/status";
import { isElsewhere } from "@/macs/mark";
import { shownLine } from "@/overview/lines";
import { change, data, useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { setSettings, setting, useSetting, yes } from "@/state/settings";
import { createShelves } from "@/state/shelves";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";
import { createSheets } from "./sheets";

/** The overviews of chats: what each is about and where it stands. */
export const briefs = createSheets<Brief>({
  luggage: "lines of chats on their way",
  known: () => data.get().briefs,
  keep: (chatId, brief) => change(({ briefs }) => ({ briefs: { ...briefs, [chatId]: brief } })),
  change: changeBrief,
});

/** The person has pressed the button once: from then on they are written when somebody comes back. The core reads it as well. */
const AGREED = "briefs";
export const useAgreed = () => useSetting(AGREED, yes);
export const agree = (on: boolean) => void setSettings({ [AGREED]: on });

/** Why there is nothing to show, by chat. */
const problems = createStore<Readonly<Record<string, string | undefined>>>({});

async function look(chatId: string) {
  try {
    if (!data.get().briefs[chatId]) await briefs.hear(chatId, () => readBrief(chatId));
    problems.set({ ...problems.get(), [chatId]: undefined });
    if (setting(AGREED, yes)) await writeBriefs([chatId], true);
  } catch (error) {
    problems.set({ ...problems.get(), [chatId]: problemText(error) });
  }
}

export const lookAgain = (chatId: string) => void look(chatId);

const AGAIN = 5 * 60_000;
const HOUR = 60 * 60_000;

/** While it is seen it stays fresh. Whether there is something new, and whether it is time, the Mac knows. */
export function useFreshBrief({ id, updatedAt, members }: Chat) {
  // After a break the stream does not repeat what has changed meanwhile.
  const asOf = useData((data) => data.digestsAsOf);
  const isQuiet = members.every(({ state }) => state === "idle");
  useWhileSeen(() => void look(id), AGAIN, `${id} ${asOf} ${isQuiet ? updatedAt : ""}`);
}

/** "Проверить 3, решить 2" */
export function yoursWords(yours: Yours | undefined): string | undefined {
  return yours && yours.check + yours.decide > 0 ? text.overview.yours.open(yours.check, yours.decide) : undefined;
}

/**
 * On a phone the head of a chat says in one line what finished work leaves to the person, or where the chat stands. Whoever comes back to the chat gets a fresh one, and in the
 * middle of a conversation nobody needs it. Undefined where there is no such line.
 */
export function useStandsOnPhone({ id, stands, yours }: Chat): string | undefined {
  const isPhone = !useMedia(WIDE);
  const isWanted = useAgreed() && isPhone && !isElsewhere(id);
  useWhileSeen(() => isWanted && void writeBriefs([id], true).catch(() => {}), HOUR, `${id} ${isWanted}`);
  return isWanted ? (yoursWords(yours) ?? (stands ? shownLine(stands) : undefined)) : undefined;
}

export function useBrief(chatId: string) {
  const known = useData((data) => data.briefs[chatId]);
  const { sheet, unsaved } = briefs.useEdited(chatId, known);
  const problem = useStore(problems, (all) => all[chatId]);
  return { brief: sheet, problem: known ? undefined : problem, unsaved };
}

/** Writes a new one, whatever is there. Whoever presses that has agreed to it. */
export async function write(chatId: string) {
  if (!setting(AGREED, yes)) agree(true);
  try {
    await writeBriefs([chatId]);
  } catch (error) {
    showNotice(text.actions.failed(problemText(error)));
  }
}

const traces = createShelves((chatId: string) => readTraces(chatId), 30_000);

/** Files, commits and time, counted anew when somebody in the chat has begun or ended. */
export function useTraces({ id, updatedAt, members }: Chat) {
  const isQuiet = members.every(({ state }) => state === "idle");
  useWhileSeen(() => void traces.load(id, true), 60_000, `${id} ${isQuiet ? updatedAt : ""}`);
  return traces.useOne(id).value;
}

/** Where a chat stands, in places with many of them. While somebody is at work or waits for the person, that says more. */
export function useStands({ stands }: Chat, status: Status): string | undefined {
  const agreed = useAgreed();
  return agreed && stands && status !== "waits" && status !== "works" ? shownLine(stands) : undefined;
}

/** Nobody has said yes or no to it yet. */
export const useIsOpen = () => useSetting(AGREED, (value) => value === undefined);

/** The person wants to know where these chats stand, and from now on of all others as well. */
export async function writeOf(chats: Chat[]) {
  if (await setSettings({ [AGREED]: true })) await writeBriefs(idsOf(chats), true).catch(() => {});
}

/** More chats than this are not shown at once, and the Mac takes a few of them at a time. */
const IN_SIGHT = 30;

const idsOf = (chats: Chat[]) =>
  chats
    .filter(({ id, archived, deletedAt }) => !archived && !deletedAt && !isElsewhere(id))
    .slice(0, IN_SIGHT)
    .map(({ id }) => id);

/** Where many chats stand together: those that are seen get their line, if there is something new to say about them. */
export function useLinesOf(chats: Chat[]) {
  const agreed = useAgreed();
  const ids = idsOf(chats);
  const wanted = agreed && ids.length > 0;
  useWhileSeen(() => wanted && void writeBriefs(ids, true).catch(() => {}), AGAIN, `${wanted}`);
}
