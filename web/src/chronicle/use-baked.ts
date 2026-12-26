import { useCallback, useEffect, useRef, useState } from "react";
import type { Chat } from "@/api/types";
import { waiting, working } from "@/lib/chats";
import { useData } from "@/state/data";
import { setSettings, setting, useSetting } from "@/state/settings";
import { askedAt, type KnownDeed, lookUp, newOf, readHow, readNames, THINGS, TOLD, useKnown } from "./known";

/** The Mac counts when the last word of an answer is written down. */
const PAUSE = 4_000;
/** Going from chat to chat is no reason to ask again and again. */
const REST = 10 * 60_000;
/** Whoever has only passed by has not seen it. */
const NOTICED = 3_000;

export interface Fresh {
  /** The newest first. */
  deeds: KnownDeed[];
  /** Nobody has told of any before: these are from the time when nothing was counted. */
  isFirst: boolean;
  /** The person knows them all, and not that something to wear has come with each. */
  isAboutThings: boolean;
  putAway(): void;
}

/**
 * What has come out of the oven, told once: when the person is not writing and nobody waits for them. Whoever writes on or goes away leaves it, and it lies
 * in the chronicle from then on.
 */
export function useBaked(chat: Chat, isTyping: boolean): Fresh | undefined {
  const how = useSetting("chronicle", readHow);
  const isReady = useData((data) => data.ready);
  const isOn = isReady && how !== "off";
  const isBusy = working(chat).length + waiting(chat).length > 0;
  useLookUps(isOn, isBusy, chat.id);
  const { done } = useKnown();
  const told = useSetting(TOLD, readNames);
  const [shown, setShown] = useState<Omit<Fresh, "putAway"> & { since: number }>();

  const isFree = isOn && !isBusy && !isTyping;
  const fresh = done && isFree ? newOf(done, told) : [];
  const things = done && isFree && told && !told.includes(THINGS) && fresh.length === 0 ? done : [];
  if (!shown && fresh.length > 0) {
    setShown({ deeds: fresh, isFirst: told === undefined && fresh.length > 1, isAboutThings: false, since: Date.now() });
  } else if (!shown && things.length > 0) {
    setShown({ deeds: things, isFirst: false, isAboutThings: true, since: Date.now() });
  }
  // Meanwhile the person has seen it on another device.
  if (shown && (shown.isAboutThings ? told?.includes(THINGS) : newOf(shown.deeds, told).length === 0)) setShown(undefined);

  const latest = useRef(shown);
  useEffect(() => {
    latest.current = shown;
  }, [shown]);
  const putAway = useCallback(() => {
    if (!latest.current) return;
    const names = [...latest.current.deeds.map(({ id }) => id), THINGS];
    void setSettings({ [TOLD]: [...new Set([...(setting(TOLD, readNames) ?? []), ...names])] });
    latest.current = undefined;
    setShown(undefined);
  }, []);
  useEffect(() => {
    if (shown && !isFree) putAway();
  }, [shown, isFree, putAway]);
  useEffect(
    () => () => {
      if (latest.current && Date.now() - latest.current.since > NOTICED) putAway();
    },
    [putAway],
  );
  return shown && { deeds: shown.deeds, isFirst: shown.isFirst, isAboutThings: shown.isAboutThings, putAway };
}

function useLookUps(isOn: boolean, isBusy: boolean, chatId: string) {
  const hasWorked = useRef(false);
  useEffect(() => {
    if (isBusy) hasWorked.current = true;
    if (!isOn || isBusy || (!hasWorked.current && Date.now() - askedAt() < REST)) return;
    const timer = setTimeout(() => {
      hasWorked.current = false;
      void lookUp();
    }, PAUSE);
    return () => clearTimeout(timer);
  }, [isOn, isBusy, chatId]);
}
