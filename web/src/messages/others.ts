import { addMember, answerMessage } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Account, Member, Provider } from "@/api/types";
import { newKey } from "@/lib/key";
import { shortName } from "@/lib/names";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { useLiving } from "@/thread/living";
import { usePeople } from "@/thread/people";
import type { Round } from "@/thread/rounds";
import { text } from "@/text";
import { isLaterAsked } from "./later-asked";

interface Other {
  name: string;
  provider: Provider;
  ask(): void;
}

/**
 * Those who were not asked and could say what they think of the same question: members of the chat first, then the
 * other subscriptions, which join it with that. Whoever has been asked something since then would have to forget it.
 */
export function useOthers({ question }: Round, way: string | undefined): Other[] {
  const { name } = usePeople();
  const { chat, thread } = useLiving();
  const accounts = useData((data) => data.accounts);
  if (question?.body.kind !== "user") return [];
  const { seq, body } = question;

  const ask = async (who: string, find: () => Promise<Member> | Member) => {
    try {
      const member = await find();
      await answerMessage(member.id, { key: newKey(), seq, way });
    } catch (error) {
      showNotice(text.said.askFailed(who, problemText(error)));
    }
  };
  const here = chat.members
    .filter(({ id }) => !body.to.includes(id) && !isLaterAsked(thread, id, seq))
    .map((member) => {
      const who = name(member.id);
      return { name: who, provider: member.provider, ask: () => void ask(who, () => member) };
    });
  const isElsewhere = ({ id, status }: Account) => status === "ready" && !chat.members.some((member) => member.accountId === id);
  // It may do what the others here may.
  const mode = chat.members[0]?.mode ?? "program";
  const named = accounts.filter(isElsewhere).map((account) => ({ id: account.id, provider: account.provider, accountName: account.name }));
  const elsewhere = named.map((account) => {
    const who = shortName(account, [...chat.members, ...named]);
    const join = () => addMember(chat.id, { accountId: account.id, mode });
    return { name: who, provider: account.provider, ask: () => void ask(who, join) };
  });
  return [...here, ...elsewhere];
}
