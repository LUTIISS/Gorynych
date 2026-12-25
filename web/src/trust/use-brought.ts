import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { answerBrought, readBrought } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Brought, Chat } from "@/api/types";
import { settingsAddress } from "@/settings/map";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { createShelves } from "@/state/shelves";
import { text } from "@/text";

/** What lies in the folder of a chat, as the Mac has seen it last. */
const broughts = createShelves<Brought>(readBrought, 60_000);

/** What there is to know, without asking for it: whoever shows the chat does that. */
export const useBroughtNow = (chatId: string | undefined) => broughts.useOne(chatId, false).value;

/** Asks when the chat comes into view, when somebody else answers in it, and as often as the Mac says that something has changed. */
export function useBrought({ id, projectId, folder, members }: Chat): Brought | undefined {
  const isReady = useData((data) => data.ready);
  const asOf = useData((data) => data.trustAsOf[projectId] ?? 0);
  const missed = useData((data) => data.digestsAsOf);
  const programs = [...new Set(members.map(({ provider }) => provider))].toSorted().join();
  useEffect(() => {
    if (isReady && programs) void broughts.load(id, true);
  }, [id, folder, programs, asOf, missed, isReady]);
  return useBroughtNow(id);
}

/** The word of the person about what they have seen. `onDone`: nothing is left to be asked. */
export function useAnswer(chatId: string, onDone: () => void) {
  const [isBusy, setBusy] = useState(false);
  /** Why it has to be said once more. */
  const [note, setNote] = useState<string>();
  const [, navigate] = useLocation();
  const words = text.trust;
  const answer = async (seen: Brought, allow: boolean) => {
    setBusy(true);
    setNote(undefined);
    try {
      const now = await answerBrought(chatId, seen.version, allow);
      broughts.put(chatId, now);
      if (now.version !== seen.version) return setNote(words.moved);
      showNotice(allow ? words.allowed : words.left, { label: words.change, run: () => navigate(settingsAddress("bounds", "starts")) });
      onDone();
    } catch (error) {
      setNote(words.failed(problemText(error)));
    } finally {
      setBusy(false);
    }
  };
  return { answer, isBusy, note };
}
