import { changeChat } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat, Check, Skill } from "@/api/types";
import { knows } from "@/slash/find";
import { text } from "@/text";
import { putChat } from "./data";
import { keeper } from "./drafts";
import { showNotice } from "./notice";
import { sendMessage } from "./send";

interface First {
  /** Of the field that the words and the files were in. */
  place: string;
  /** `by` is an account: until now there were no members. */
  check?: Check;
  words: string;
  skill?: Skill;
  hasFiles: boolean;
  /** It was one of the quick replies. */
  isOffered?: boolean;
}

/**
 * The members of a chat are known only when it is there, so the check is set after it, and then the task goes to those who
 * are checked and who know what is called. If the Mac does not take the check, the work begins all the same: it can be
 * switched on until the work is done.
 */
export async function sayFirst({ id, members }: Chat, { place, check, words, skill, hasFiles, isOffered }: First) {
  const checker = members.find(({ accountId }) => accountId === check?.by);
  if (checker && check) {
    try {
      putChat(await changeChat(id, { check: { by: checker.id, rounds: check.rounds } }));
    } catch (error) {
      showNotice(text.check.notSet(problemText(error)));
    }
  }
  const to = members.filter((member) => member !== checker && knows(skill, member.provider));
  // Only the one who checks knows it. Then it is the one who is meant.
  const all = to.length > 0 ? to : members.filter(({ provider }) => knows(skill, provider));
  const everyone = all.map((member) => member.id);
  if (words || hasFiles) void sendMessage(id, words, everyone, { filesOf: place, offered: isOffered, begun: keeper.take(place) });
}
