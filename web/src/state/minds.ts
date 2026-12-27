import { useEffect, useState } from "react";
import { changeMember, mindsBack, mindsEverywhere, readOtherMinds } from "@/api/calls";
import { problemText } from "@/api/request";
import type { HadMind, Member, Mind, Provider } from "@/api/types";
import { shortName } from "@/lib/names";
import { chatsOf, type Choices, type Minds } from "@/mind/mind";
import { text } from "@/text";
import { data, useData } from "./data";
import { showNotice } from "./notice";
import { setSettings, setting, useSetting } from "./settings";
import { createStore, useStore } from "./store";
import { createWishes } from "./wishes";

const shown = createStore<Record<string, Mind>>({});

const chatWith = (memberId: string) => data.get().chats.find(({ members }) => members.some(({ id }) => id === memberId));

const wishes = createWishes<Mind>({
  change: (memberId, { model = "", effort = "" }) => changeMember(memberId, { model, effort }),
  known(memberId) {
    const chat = chatWith(memberId);
    const member = chat?.members.find(({ id }) => id === memberId);
    return chat && member ? { choice: { model: member.model, effort: member.effort }, rev: chat.rev } : undefined;
  },
  show: (next, soon) => (soon ? shown.setSoon(next) : shown.set(next)),
  failed(memberId, error) {
    const members = chatWith(memberId)?.members ?? [];
    const member = members.find(({ id }) => id === memberId);
    showNotice(text.mind.failed(member ? shortName(member, members) : text.chat.gone, problemText(error)));
  },
  isSame: (one, other) => one.model === other.model && one.effort === other.effort,
});

data.subscribe(() => wishes.look());

export const chooseMinds = (minds: Choices) => Object.entries(minds).forEach(([memberId, mind]) => wishes.wish([memberId], mind));

/** For whoever is about to send a message: it is answered by whom the page has named, or not at all. */
export const mindsSettled = wishes.settled;

/** What was chosen for a member, even if the Mac has not agreed yet. */
export function useMindOf(): (member: Member) => Mind {
  const chosen = useStore(shown, (value) => value);
  return ({ id, model, effort }) => chosen[id] ?? { model, effort };
}

const NONE: Minds = {};

/** The setting `minds`. The core reads it as well. */
export const readMinds = (value: unknown): Minds => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Minds) : NONE);

/** Of the programs that are named. The others stay as they are. */
export function setUsualMinds(minds: Minds) {
  const next = Object.entries({ ...setting("minds", readMinds), ...minds }).filter(([, { model, effort }]) => model || effort);
  return setSettings({ minds: next.length > 0 ? Object.fromEntries(next) : null });
}

/** Whoever does something else than usual, and the programs of those for whom that would be another model in a conversation that has begun. */
export interface Others {
  who: HadMind[];
  anew: Provider[];
}

const NOBODY: Others = { who: [], anew: [] };

/** Only the Mac knows it: it looks into conversations that nobody has opened for long. While it does, and when it cannot say, that is nobody. */
export function useOthers(providers: Provider[], isAsked = true): Others {
  const [others, setOthers] = useState(NOBODY);
  const whose = providers.join();
  const usual = JSON.stringify(useSetting("minds", readMinds));
  const chosen = useData(({ chats }) => {
    const theirs = chats.flatMap(({ members }) => members).filter(({ provider, model, effort }) => (model ?? effort) && providers.includes(provider));
    return theirs.map(({ id, model, effort }) => [id, model, effort].join(" ")).join();
  });
  useEffect(() => {
    if (!isAsked) return;
    let isWanted = true;
    const all = whose.split(",").map(async (one) => {
      const provider = one as Provider;
      return { provider, who: await readOtherMinds(provider) };
    });
    void Promise.all(all).then(
      (each) =>
        isWanted && setOthers({ who: each.flatMap(({ who }) => who), anew: each.filter(({ who }) => who.some(({ anew }) => anew)).map(({ provider }) => provider) }),
      () => isWanted && setOthers(NOBODY),
    );
    return () => {
      isWanted = false;
    };
  }, [whose, isAsked, usual, chosen]);
  return isAsked ? others : NOBODY;
}

/** Every chat of these programs does as usual from now on. No message is lost by it, and it can be taken back for as long as that is said. */
export async function takeUsualEverywhere(providers: Provider[]) {
  try {
    const had = (await Promise.all(providers.map(mindsEverywhere))).flat();
    const run = () => void mindsBack(had).catch((error) => showNotice(text.mind.notBack(problemText(error))));
    showNotice(text.mind.isEverywhere(chatsOf(data.get().chats, had)), { label: text.mind.undo, run });
  } catch (error) {
    showNotice(text.mind.notEverywhere(problemText(error)));
  }
}
