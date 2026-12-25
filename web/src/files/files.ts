import { dropFile, sendCopy, sendFile } from "@/api/calls";
import { isRefusal, problemText } from "@/api/request";
import type { Attachment } from "@/api/types";
import { stayAwake } from "@/lib/awake";
import { data } from "@/state/data";
import { keeper, NEW, whenChanged } from "@/state/drafts";
import type { Draft } from "@/state/keeper";
import { holdsBack, takesAlong } from "@/state/luggage";
import { text } from "@/text";
import { draw, mayBeDrawn } from "./draw";
import { holdPicture } from "./own";
import { type Carried, type Chosen, createWay, NOTHING } from "./way";

/** If the Mac does not hear of it, it forgets the file by itself after a day. */
export const forgetOnMac = (id: string) => void dropFile(id).catch(() => {});

export const way = createWay({
  isPicture: mayBeDrawn,
  draw: (file, longest, calledOff) => draw({ file, longest }, calledOff),
  send: sendFile,
  copy: (id, { picture, drawn }, calledOff) => sendCopy(id, picture, drawn, calledOff),
  drop: forgetOnMac,
  address: (drawing) => URL.createObjectURL(drawing),
  forget: (address) => URL.revokeObjectURL(address),
  hold: holdPicture,
  isRefusal,
  reason: problemText,
  changed(place) {
    if (!isField(place)) return;
    keeper.write(place, { files: filesAt(place).flatMap(({ state, there }) => (state === "there" && there ? [there] : [])) });
  },
});

/** A message on its way has a place too, and nobody goes on with that elsewhere. */
const isField = (place: string) => place === NEW || data.get().chats.some(({ id }) => id === place);

const filesAt = (place: string) => (way.held.get()[place] ?? NOTHING).files;

whenChanged((place, draft) => way.show(place, draft?.files ?? []));

/** Their bytes were only in the page before this one, so all that is left of them is their names. */
const lost = takesAlong("files on their way", (): Record<string, string[]> => {
  const onTheWay = (place: string) => filesAt(place).flatMap(({ state, name }) => (state === "there" ? [] : [name]));
  const all = Object.keys(way.held.get()).filter(isField).map((place) => [place, onTheWay(place)] as const);
  return Object.fromEntries(all.filter(([, names]) => names.length > 0));
});
for (const [place, names] of Object.entries(lost ?? {})) way.add(place, [], text.files.leftBehind(names));

interface Taken {
  draft?: Draft;
  /** Also those that are still on their way: their bytes are only in that page. */
  files: Carried[];
}

declare global {
  interface Window {
    /** Gives what was begun in a chat to the window that it is taken out into. */
    gorynychGives?: (chatId: string) => Taken;
  }
}

if (typeof window !== "undefined") {
  window.gorynychGives = (chatId) => {
    const files = way.carried(chatId);
    const draft = keeper.handOver(chatId);
    way.letGo(chatId);
    return { draft, files };
  };
  takeFromOpener();
}

/** Only a browser has it: in the app every window is a page of its own, and none has opened another. */
function takeFromOpener() {
  const [, chatId] = /^\/w\/([^/]+)/.exec(window.location.pathname) ?? [];
  if (!chatId) return;
  try {
    const taken = (window.opener as Window | null)?.gorynychGives?.(chatId);
    if (!taken) return;
    if (taken.draft) keeper.goOnWith({ drafts: { [chatId]: taken.draft }, ending: [] });
    // Loaded anew, this window has what it needs already, and the other page gives nothing.
    way.show(chatId, keeper.drafts.get()[chatId]?.files ?? []);
    const onTheWay = taken.files.filter(({ there }) => !there);
    if (onTheWay.length > 0) way.add(chatId, onTheWay);
  } catch {
    // The page was opened by somebody else's page, and that one is closed to us.
  }
}

/** Until the Mac has them their bytes are only here. */
holdsBack(() => Object.values(way.held.get()).some(({ files }) => files.some(({ state }) => state !== "there")));

let letSleep: (() => void) | undefined;

way.held.subscribe(() => {
  const isGoing = Object.values(way.held.get()).some(({ files }) => files.some(({ state }) => state === "going"));
  // A phone that is only watched goes to sleep, and cuts the way off with it.
  if (isGoing) letSleep ??= stayAwake();
  else {
    letSleep?.();
    letSleep = undefined;
  }
});

/** What the files have become on the Mac. Nothing while one of them is missing there. */
export function allThere(files: readonly Chosen[]): Attachment[] | undefined {
  const there = files.flatMap((file) => (file.state === "there" && file.there) || []);
  return there.length === files.length ? there : undefined;
}
