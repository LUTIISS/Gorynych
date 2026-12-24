import type { Live } from "@/api/types";
import { data } from "@/state/data";
import { createStore, useStore } from "@/state/store";

/** Words come in bursts. So long after the last ones somebody is still speaking, in milliseconds. */
export const BREATH = 1_100;

const speakers = createStore<ReadonlySet<string>>(new Set());
const silences = new Map<string, ReturnType<typeof setTimeout>>();

/** The members whose answer has got longer since `before`. */
export function heard(before: Record<string, Live>, now: Record<string, Live>): string[] {
  return Object.values(now).flatMap(({ memberId, text }) => (text !== "" && text !== before[memberId]?.text ? [memberId] : []));
}

function fallSilent(id: string) {
  silences.delete(id);
  speakers.set(new Set([...speakers.get()].filter((other) => other !== id)));
}

let known = data.get().live;
data.subscribe(() => {
  const { live } = data.get();
  if (live === known) return;
  const ids = heard(known, live);
  known = live;
  for (const id of ids) {
    clearTimeout(silences.get(id));
    silences.set(id, setTimeout(fallSilent, BREATH, id));
  }
  if (ids.some((id) => !speakers.get().has(id))) speakers.set(new Set([...speakers.get(), ...ids]));
});

/** Whether words of this member are coming right now. */
export const useSpeaks = (memberId: string): boolean => useStore(speakers, (ids) => ids.has(memberId));

/** Whether words of any of them are coming right now. */
export const useSpeaksAny = (members: { id: string }[]): boolean => useStore(speakers, (ids) => members.some(({ id }) => ids.has(id)));
