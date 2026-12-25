import { useEffect, useMemo } from "react";
import { here } from "@/api/calls";
import type { Away } from "@/api/types";
import type { News } from "@/lib/chats";
import { TOUCH } from "@/lib/hooks";
import { useData } from "./data";
import { createStore, useStore } from "./store";

/** When nobody was here, for some hours after the person has come back. The Mac knows it for all devices. */
export const away = createStore<Away | undefined>(undefined);
/** The person knows what has ended meanwhile. */
export const forgetAway = () => away.set(undefined);

/** The chat that was opened from among the news, as long as it is open. */
const opened = createStore<string | undefined>(undefined);
export const openNews = (chatId: string | undefined) => opened.set(chatId);

/** For the order of the list: undefined unless the person has just come back. */
export const newsNow = (): News | undefined => {
  const time = away.get();
  return time && { ...time, opened: opened.get() };
};

export function useNewsTime(): News | undefined {
  const time = useStore(away, (time) => time);
  const chatId = useStore(opened, (id) => id);
  return useMemo(() => time && { ...time, opened: chatId }, [time, chatId]);
}

const EVERY = 5 * 60_000;
/** When the Mac did not answer. */
const SOON = 30_000;
let next = 0;

function tell() {
  if (Date.now() < next || document.visibilityState !== "visible") return;
  next = Date.now() + EVERY;
  here().then(
    ({ since, until }) => {
      if (!since || !until) away.set(undefined);
      // The same time again is no news for the page.
      else if (away.get()?.since !== since) away.set({ since, until });
    },
    () => (next = Date.now() + SOON),
  );
}

/** What only a person does. A page that is open all night says nothing about where they are. */
const SIGNS = ["pointermove", "pointerdown", "wheel", "keydown"];

function onSign(event: Event) {
  // The browser tells of a move as well when something changes under a pointer that lies still.
  const isStill = event instanceof PointerEvent && event.type === "pointermove" && !event.movementX && !event.movementY;
  if (!isStill) tell();
}

/** Says to the Mac every now and then that somebody is here. */
export function useSignsOfThePerson() {
  const ready = useData((data) => data.ready);
  useEffect(() => {
    if (!ready) return;
    const options = { capture: true, passive: true };
    for (const sign of SIGNS) window.addEventListener(sign, onSign, options);
    // A phone does not light up by itself.
    const onSight = () => {
      if (matchMedia(TOUCH).matches) tell();
    };
    onSight();
    document.addEventListener("visibilitychange", onSight);
    return () => {
      for (const sign of SIGNS) window.removeEventListener(sign, onSign, options);
      document.removeEventListener("visibilitychange", onSight);
    };
  }, [ready]);
}
