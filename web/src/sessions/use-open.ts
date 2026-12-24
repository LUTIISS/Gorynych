import { useEffect, useRef } from "react";
import { useLocation } from "wouter";
import type { Chat, NewMember, Session } from "@/api/types";
import { chatAddress } from "@/lib/windows";
import { titleOf } from "@/state/chat-actions";
import { hideNotice, showNotice } from "@/state/notice";
import { opener } from "@/sessions/shelf";
import { text } from "@/text";

/**
 * Opens a conversation as a chat and goes there. Whoever has left the page meanwhile is not taken away from where they
 * are: a notice says that it is ready.
 */
export function useOpenSession(): (session: Session, members?: NewMember[], replace?: boolean) => Promise<void> {
  const [, navigate] = useLocation();
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);
  const go = (chat: Chat, replace?: boolean) =>
    navigate(chatAddress(chat.id), { replace, state: replace ? undefined : { fromList: true } });

  return async (session, members, replace) => {
    if (opener.now.get().busy) return;
    const chat = await opener.open(session, members);
    if (isHere.current) return chat && go(chat, replace);
    const { problem } = opener.now.get();
    const words = text.sessions;
    if (chat) {
      const follow = () => {
        hideNotice();
        go(chat);
      };
      showNotice(words.opened(titleOf(chat)), { label: words.toChat, run: follow });
    } else if (problem) showNotice(words.notOpened(session.title, problem.words));
  };
}
