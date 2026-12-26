import { Split } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { branchOff } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat, ChatEvent } from "@/api/types";
import { ChatLink } from "@/components/chat-link";
import { way as files } from "@/files/files";
import { newKey } from "@/lib/key";
import { chatAddress, isAlone, openChatWindow } from "@/lib/windows";
import { titleOf } from "@/state/chat-actions";
import { putChat, useData } from "@/state/data";
import { keeper } from "@/state/drafts";
import { showNotice } from "@/state/notice";
import { sameWhileSame } from "@/state/store";
import { usePeople } from "@/thread/people";
import { choiceOf } from "@/together/recipients";
import { text } from "@/text";

interface From {
  seq: number;
  /** With the message and the answers to it. */
  answers?: boolean;
  /** With this member alone. */
  only?: string;
  way?: string;
}

/** Those who were asked, as they are called in the other chat. Nothing when that is everybody. */
function askedIn(made: Chat, { members }: Chat, to: readonly string[]): readonly string[] | undefined {
  const accounts = members.filter(({ id }) => to.includes(id)).map(({ accountId }) => accountId);
  const asked = made.members.filter(({ accountId }) => accounts.includes(accountId)).map(({ id }) => id);
  return asked.length > 0 && asked.length < made.members.length ? asked : undefined;
}

/** Makes a chat of its own from what was said up to there, and goes to it. `question`: it waits in the field there. */
export function useBranch() {
  const { chat } = usePeople();
  const [, navigate] = useLocation();
  return async (from: From, question?: ChatEvent) => {
    try {
      const made = await branchOff(chat.id, { key: newKey(), ...from });
      putChat(made);
      if (question?.body.kind === "user") {
        const once = askedIn(made, chat, question.body.to);
        keeper.write(made.id, { words: question.body.text, choice: choiceOf({ turned: [], once }) });
        const beside = question.body.files ?? [];
        if (beside.length > 0) files.add(made.id, beside.map((there) => ({ name: there.name, there })));
      }
      if (isAlone()) openChatWindow(made.id);
      else navigate(chatAddress(made.id));
    } catch (error) {
      showNotice(text.branch.failed(problemText(error)));
    }
  };
}

/** A quiet line between two messages, with the way to the other chat. */
function Line({ words, chat }: { words: string; chat: Chat }) {
  return (
    <p className="flex items-center gap-2 px-3.5 text-small text-muted-foreground md:px-4">
      <Split aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0">
        {words}{" "}
        <ChatLink
          chatId={chat.id}
          className="rounded-sm text-soft-foreground underline underline-offset-3 wrap-anywhere hover:text-foreground pointer-coarse:-my-3.25 pointer-coarse:py-3.25"
        >
          {titleOf(chat)}
        </ChatLink>
      </span>
    </p>
  );
}

/** Where this chat has gone its own way. When the first one is gone there is nothing to lead to. */
export function CameFrom({ chatId }: { chatId: string }) {
  const first = useData(({ chats }) => chats.find(({ id }) => id === chatId));
  return first ? <Line words={text.branch.from} chat={first} /> : null;
}

/**
 * The chats that have gone their own way from this one, by the last message that both have. Only a word about one of them is news here:
 * whoever draws the whole chat asks for this, and agents at work in ten others would have it drawn anew all the time.
 */
export function useBranches(chatId: string): ReadonlyMap<number, Chat[]> {
  const [same] = useState(() => sameWhileSame<Chat>());
  const own = useData(({ chats }) => same(chats.filter(({ branch, deletedAt }) => branch?.chatId === chatId && !deletedAt)));
  return useMemo(() => {
    const bySeq = new Map<number, Chat[]>();
    for (const chat of own) bySeq.set(chat.branch!.seq, [...(bySeq.get(chat.branch!.seq) ?? []), chat]);
    return bySeq;
  }, [own]);
}

export function BranchedOff({ chats = [] }: { chats?: Chat[] }) {
  return chats.map((chat) => <Line key={chat.id} words={text.branch.to} chat={chat} />);
}
