import { changeMember } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Member, Mode } from "@/api/types";
import { shortName } from "@/lib/names";
import { text } from "@/text";
import { data } from "./data";
import { showNotice } from "./notice";
import { createStore, useStore } from "./store";
import { createWishes } from "./wishes";

/** Going round with Shift+Tab, a mode has to stand for this long before the Mac hears of it. */
export const SETTLE = 450;

const shown = createStore<Record<string, Mode>>({});

const chatWith = (memberId: string) => data.get().chats.find(({ members }) => members.some(({ id }) => id === memberId));

const wishes = createWishes<Mode>({
  change: (memberId, mode) => changeMember(memberId, { mode }),
  known(memberId) {
    const chat = chatWith(memberId);
    const member = chat?.members.find(({ id }) => id === memberId);
    return chat && member ? { choice: member.mode, rev: chat.rev } : undefined;
  },
  show: (next, soon) => (soon ? shown.setSoon(next) : shown.set(next)),
  failed(memberId, error) {
    const members = chatWith(memberId)?.members ?? [];
    const member = members.find(({ id }) => id === memberId);
    showNotice(text.mode.failed(member ? shortName(member, members) : text.chat.gone, problemText(error)));
  },
});

data.subscribe(() => wishes.look());

export const chooseMode = wishes.wish;

/** For whoever is about to send a message: nobody may answer it more freely than the page says. */
export const modesSettled = wishes.settled;

/** The mode of a member as the person has chosen it, even if the Mac has not agreed yet. */
export function useModeOf(): (member: Member) => Mode {
  const chosen = useStore(shown, (value) => value);
  return ({ id, mode }) => chosen[id] ?? mode;
}
