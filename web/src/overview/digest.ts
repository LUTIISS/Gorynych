import { changeDigest, makeDigest, readDigest } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Digest } from "@/api/types";
import { useWhileSeen } from "@/lib/hooks";
import { change, data, useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";
import { createSheets } from "./sheets";

/** The overviews of projects. */
export const digests = createSheets<Digest>({
  luggage: "lines on their way",
  known: () => data.get().digests,
  keep: (projectId, digest) => change(({ digests }) => ({ digests: { ...digests, [projectId]: digest } })),
  change: changeDigest,
});

/** How the last question to the Mac went, by project. */
interface Asked {
  going: boolean;
  problem?: string;
}

const asked = createStore<Readonly<Record<string, Asked>>>({});

const putAsked = (projectId: string, next: Asked) => asked.set({ ...asked.get(), [projectId]: next });

/**
 * What the Mac has, and a new one if that one is old. The first one is never begun from here: it costs a little of a
 * subscription, so the person says when.
 */
async function look(projectId: string) {
  if (asked.get()[projectId]?.going) return;
  putAsked(projectId, { going: true });
  try {
    const known = data.get().digests[projectId];
    const { at } = known?.at ? known : await digests.hear(projectId, () => readDigest(projectId));
    // Its answer is the whole digest, whether a new one is begun or not.
    if (at) await digests.hear(projectId, () => makeDigest(projectId, true));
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
  const { sheet, unsaved } = digests.useEdited(projectId, known);
  const problem = useStore(asked, (all) => all[projectId]?.problem);
  return { digest: sheet, problem: known ? undefined : problem, unsaved };
}

export const lookAgain = (projectId: string) => void look(projectId);

/** Begins to write a new one, whatever is there. */
export async function make(projectId: string) {
  try {
    await digests.hear(projectId, () => makeDigest(projectId));
  } catch (error) {
    showNotice(text.actions.failed(problemText(error)));
  }
}
