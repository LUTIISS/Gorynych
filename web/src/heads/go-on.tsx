import { useState } from "react";
import { addMember, changeChat, changeWaiting } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Account, Chat, Member } from "@/api/types";
import { Button } from "@/components/ui/button";
import { useNow } from "@/lib/hooks";
import { resetWords } from "@/lib/limits";
import { accountName } from "@/lib/names";
import { putChat, useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { sendMessage } from "@/state/send";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import { FireMark } from "./fire-mark";
import { spentWindow, standInFor } from "./fire";

/**
 * An answer has broken off because the subscription is used up. Once more would only break off again until the window starts
 * anew. So here is when that is, and who can go on at once, with one press.
 */
export function GoOnWith({ memberId }: { memberId: string }) {
  const { chat, member, name } = usePeople();
  const accounts = useData((data) => data.accounts);
  const now = useNow();
  const [isAsked, setAsked] = useState(false);
  const left = member(memberId);
  const account = accounts.find(({ id }) => id === left?.accountId);
  const window = account && spentWindow(account, now);
  if (!left || !window) return null;
  const next = standInFor(account, accounts, now);

  const goOn = async (to: Account) => {
    setAsked(true);
    try {
      await handOver(chat, left, to, text.fire.words(name(memberId)));
    } catch (error) {
      showNotice(text.fire.failed(problemText(error)));
      setAsked(false);
    }
  };

  return (
    <>
      <p className="flex basis-full items-center gap-2 text-muted-foreground">
        <FireMark account={account} now={now} />
        <span className="min-w-0">{[text.fire.spent(window.label), resetWords(window, now)].filter(Boolean).join(", ")}</span>
      </p>
      {next ? (
        <Button size="compact" disabled={isAsked} onClick={() => void goOn(next)}>
          <FireMark account={next} now={now} />
          {text.fire.goOn(accountName(next))}
        </Button>
      ) : null}
    </>
  );
}

/**
 * Whoever goes on is in the chat already or comes into it, plays the same part, and gets the word where the other one stopped.
 * What waits in the line for the one that is used up comes to the new one as well.
 */
async function handOver(chat: Chat, left: Member, to: Account, words: string) {
  const isSame = to.provider === left.provider;
  const next =
    chat.members.find(({ accountId }) => accountId === to.id) ??
    (await addMember(chat.id, { accountId: to.id, ...(isSame && { model: left.model, effort: left.effort }), mode: left.mode, role: left.role }));
  if (chat.check?.by === left.id) putChat(await changeChat(chat.id, { check: { ...chat.check, by: next.id } }));
  await sendMessage(chat.id, words, [next.id]);
  // After it: whoever is free would begin with the line.
  for (const { id, to: whom } of chat.line ?? []) {
    if (!whom.includes(left.id)) continue;
    const others = whom.map((one) => (one === left.id ? next.id : one));
    putChat(await changeWaiting(id, { to: [...new Set(others)] }));
  }
}
