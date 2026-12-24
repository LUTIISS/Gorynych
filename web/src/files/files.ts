import { dropFile, sendCopy, sendFile } from "@/api/calls";
import { isRefusal, problemText } from "@/api/request";
import type { Attachment } from "@/api/types";
import { stayAwake } from "@/lib/awake";
import { data } from "@/state/data";
import { keepFiles, whenTaken } from "@/state/drafts";
import { holdsBack } from "@/state/luggage";
import { NEW } from "@/state/new-chat";
import { draw, mayBeDrawn } from "./draw";
import { holdPicture } from "./own";
import { type Chosen, createWay } from "./way";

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
    // A message on its way has a place too, and nobody goes on with it elsewhere.
    if (place === NEW || data.get().chats.some(({ id }) => id === place)) keepFiles(place, way.carried(place));
  },
});

/** The message has moved into a window of its own, and there its files go on. */
whenTaken((chatId) => way.letGo(chatId));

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
