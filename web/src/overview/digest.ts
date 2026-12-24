import { useMemo } from "react";
import { changeDigest, type DigestChange, makeDigest, readDigest } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Digest } from "@/api/types";
import { useWhileSeen } from "@/lib/hooks";
import { newKey } from "@/lib/key";
import { change, data, useData } from "@/state/data";
import { takesAlong } from "@/state/luggage";
import { hideNotice, showNotice } from "@/state/notice";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";
import { arrived, type Edit, edited, holdsWords, lineOf, renamed } from "./edits";

const NONE: readonly Edit[] = [];

type Edits = Readonly<Record<string, readonly Edit[]>>;

/** By project, the oldest first. */
const edits = createStore<Edits>(takesAlong("lines on their way", (): Edits => edits.get()) ?? {});

const putEdits = (projectId: string, update: (held: readonly Edit[]) => readonly Edit[]) =>
  edits.set({ ...edits.get(), [projectId]: update(edits.get()[projectId] ?? NONE) });

/** How the last question to the Mac went, by project. */
interface Asked {
  going: boolean;
  problem?: string;
}

const asked = createStore<Readonly<Record<string, Asked>>>({});

const putAsked = (projectId: string, next: Asked) => asked.set({ ...asked.get(), [projectId]: next });

/**
 * The news come by two ways, and a digest has no number that tells the older one. The stream is in order, an answer may be
 * late, so an answer counts only when the stream has said nothing since the question.
 */
async function hear(projectId: string, ask: () => Promise<Digest>): Promise<Digest> {
  const before = data.get().digests[projectId];
  const answer = await ask();
  change(({ digests }) => (digests[projectId] === before ? { digests: { ...digests, [projectId]: answer } } : {}));
  return answer;
}

/**
 * What the Mac has, and a new one if that one is old. The first one is never begun from here: it costs a little of a
 * subscription, so the person says when.
 */
async function look(projectId: string) {
  if (asked.get()[projectId]?.going) return;
  putAsked(projectId, { going: true });
  try {
    const known = data.get().digests[projectId];
    const { at } = known?.at ? known : await hear(projectId, () => readDigest(projectId));
    // Its answer is the whole digest, whether a new one is begun or not.
    if (at) await hear(projectId, () => makeDigest(projectId, true));
    putAsked(projectId, { going: false });
  } catch (error) {
    putAsked(projectId, { going: false, problem: problemText(error) });
  }
}

const AGAIN = 5 * 60_000;

/** While the overview is seen it stays fresh: the Mac writes a new one when there is something new to write. */
export function useFreshDigest(projectId: string) {
  // After a break the stream does not repeat what has changed meanwhile.
  const asOf = useData((data) => data.digestsAsOf);
  useWhileSeen(() => void look(projectId), AGAIN, `${projectId} ${asOf}`);
}

interface Overview {
  /** With everything the person has done to it, also what the Mac has not heard of yet. */
  digest: Digest | undefined;
  /** Why there is nothing to show. */
  problem: string | undefined;
  /** By line: why the words that were typed there are not on the Mac yet. */
  unsaved: Readonly<Record<string, string>>;
}

export function useDigest(projectId: string): Overview {
  const known = useData((data) => data.digests[projectId]);
  const own = useStore(edits, (all) => all[projectId] ?? NONE);
  const problem = useStore(asked, (all) => all[projectId]?.problem);
  const digest = useMemo(() => known && own.reduce(edited, known), [known, own]);
  const unsaved = useMemo(
    () => Object.fromEntries(own.flatMap((edit) => (edit.problem ? [[lineOf(edit), edit.problem]] : []))),
    [own],
  );
  return { digest, problem: known ? undefined : problem, unsaved };
}

export const lookAgain = (projectId: string) => void look(projectId);

/** Begins to write a new one, whatever is there. */
export async function make(projectId: string) {
  try {
    await hear(projectId, () => makeDigest(projectId));
  } catch (error) {
    showNotice(text.actions.failed(problemText(error)));
  }
}

const turns = new Map<string, Promise<void>>();

/** Is seen at once and goes to the Mac one after another, so the lines keep the order they were written in. */
export function edit(projectId: string, change: DigestChange) {
  const list = change.do === "add" ? data.get().digests[projectId]?.[change.list] : undefined;
  begin(projectId, { key: newKey(), change, before: list && new Set(list.map(({ id }) => id)) });
}

function begin(projectId: string, edit: Edit) {
  putEdits(projectId, (held) => [...held.filter(({ key }) => key !== edit.key), edit]);
  turns.set(projectId, (turns.get(projectId) ?? Promise.resolve()).then(() => send(projectId, edit.key)));
}

async function send(projectId: string, key: string) {
  // Read only now: the line may have got its real name while this one was waiting for its turn.
  const edit = edits.get()[projectId]?.find((one) => one.key === key);
  if (!edit) return;
  const drop = (held: readonly Edit[]) => held.filter((one) => one.key !== key);
  try {
    const answer = await hear(projectId, async () => ({
      ...(await changeDigest(projectId, edit.change)),
      // The answer to a change does not say that a new one is being written.
      making: data.get().digests[projectId]?.making,
    }));
    const line = edit.change.do === "add" ? arrived(answer[edit.change.list], edit) : undefined;
    putEdits(projectId, (held) => (line ? drop(held).map((one) => renamed(one, key, line.id)) : drop(held)));
  } catch (error) {
    const problem = problemText(error);
    if (holdsWords(edit)) {
      putEdits(projectId, (held) => held.map((one) => (one.key === key ? { ...one, problem } : one)));
      return;
    }
    putEdits(projectId, drop);
    const again = () => {
      hideNotice();
      begin(projectId, edit);
    };
    showNotice(text.overview.notSaved(problem), { label: text.common.retry, run: again });
  }
}

/** The words of this line once more. */
export function saveAgain(projectId: string, line: string) {
  for (const edit of edits.get()[projectId] ?? NONE) {
    if (edit.problem && lineOf(edit) === line) begin(projectId, { ...edit, problem: undefined });
  }
}

/** Lets go of the words that the Mac has not taken. */
export function forgetUnsaved(projectId: string, line: string) {
  putEdits(projectId, (held) => held.filter((edit) => !edit.problem || lineOf(edit) !== line));
}
