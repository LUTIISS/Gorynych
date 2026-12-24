import { MessageSquare, MessageSquarePlus, UsersRound } from "lucide-react";
import { memo } from "react";
import type { Account, Chat, Project, Session } from "@/api/types";
import { ChatLink } from "@/components/chat-link";
import { Marked } from "@/components/marked";
import { ProviderMark } from "@/components/provider-mark";
import { type MenuGroups, MoreButton, WithContextMenu } from "@/components/ui/menu";
import { Pill } from "@/components/ui/pill";
import { clock } from "@/lib/time";
import { marksOf } from "@/lib/words";
import { keyOf, whereOf } from "@/sessions/sessions";
import { TerminalSign } from "@/sessions/terminal-sign";
import { useKeptFocus } from "@/shell/chat-row";
import { providerNames, text } from "@/text";

interface SessionLineProps {
  session: Session;
  project?: Project;
  /** Named when it is not the main one of its program. */
  account?: Account;
  /** It goes on in this chat already. */
  chat?: Chat;
  /** What was looked for. */
  words: string;
  isOpening: boolean;
  /** Why it was not opened. */
  problem?: string;
  /** What can be done with it. They stay the same, so that a word in a terminal does not draw hundreds of lines anew. */
  acts: SessionActs;
}

export interface SessionActs {
  open(session: Session): void;
  toChat(chat: Chat): void;
  choose(session: Session): void;
}

const press = "flex min-w-0 flex-1 items-start gap-3 rounded-lg py-1.75 ps-2 text-start";

/** One conversation on the page of all of them. Pressed, it becomes a chat, or leads to the one it already is. */
export const SessionLine = memo(function SessionLine(props: SessionLineProps) {
  const { session, chat, isOpening, problem, acts } = props;
  const kept = useKeptFocus(keyOf(session), "data-session");
  const words = text.sessions;
  const menu: MenuGroups = [
    [
      chat
        ? { label: words.toChat, icon: MessageSquare, run: () => acts.toChat(chat) }
        : { label: words.goOn, icon: MessageSquarePlus, run: () => acts.open(session) },
      { label: words.choose, icon: UsersRound, run: () => acts.choose(session) },
    ],
  ];
  const inside = <Inside {...props} />;
  return (
    <li>
      <WithContextMenu groups={menu}>
        <div
          {...kept}
          className="group/row flex min-w-0 items-center rounded-lg transition-colors duration-150 hover:bg-hover has-[[data-state=open]]:bg-hover"
        >
          {chat ? (
            <ChatLink chatId={chat.id} className={press}>
              {inside}
            </ChatLink>
          ) : (
            <button
              type="button"
              aria-haspopup={session.live ? "dialog" : undefined}
              aria-busy={isOpening}
              onClick={() => acts.open(session)}
              className={press}
            >
              {inside}
            </button>
          )}
          <MoreButton
            label={text.actions.label(session.title)}
            groups={menu}
            className="opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 group-has-[:focus-visible]/row:opacity-100 pointer-coarse:opacity-100 data-[state=open]:opacity-100"
          />
        </div>
      </WithContextMenu>
      {problem ? (
        <p role="alert" className="pe-2 pb-2 ps-9.5 text-small text-danger wrap-anywhere">
          {problem}
        </p>
      ) : null}
    </li>
  );
});

function Inside({ session, project, account, chat, words, isOpening }: SessionLineProps) {
  const { provider, title, at, live } = session;
  const where = whereOf(session, project);
  const state = live && text.sessions.live[live];
  return (
    <>
      <ProviderMark provider={provider} busy={isOpening} className="mt-1 size-4.5" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="line-clamp-2 wrap-anywhere">
          <Marked text={title} marks={marksOf(title, words)} />
        </span>
        <span className="flex min-w-0 flex-wrap gap-x-3 text-small text-muted-foreground">
          <span className="sr-only">{providerNames[provider]}</span>
          {account ? <span>{account.name}</span> : null}
          <span className="min-w-0 truncate">
            <Marked text={where} marks={marksOf(where, words)} />
          </span>
          {/* Where there is no room for it at the end */}
          {state && !isOpening ? <span className="sm:hidden">{state}</span> : null}
        </span>
      </span>
      <span className="flex h-(--text-body--line-height) shrink-0 items-center gap-2 text-small text-muted-foreground">
        {chat ? <Pill className="px-2 py-0 font-normal">{text.sessions.here}</Pill> : null}
        {isOpening ? (
          <span role="status">{text.sessions.going}</span>
        ) : live ? (
          <>
            <TerminalSign of={session} />
            <span className="max-sm:hidden">{state}</span>
          </>
        ) : (
          <time dateTime={at} className="tabular-nums">
            {clock(at)}
          </time>
        )}
      </span>
    </>
  );
}

/** Has the shape of the lines that will come. */
export function LinesToCome({ count }: { count: number }) {
  return (
    <div role="status" aria-label={text.common.loading}>
      {Array.from({ length: count }, (_, place) => (
        <div key={place} className="flex items-start gap-3 py-1.75 ps-2">
          <span className="skeleton mt-1 size-4.5 rounded-full" />
          <span className="flex flex-1 flex-col">
            <span className="skeleton my-1 h-4 w-1/2" />
            <span className="skeleton my-0.75 h-3 w-1/4" />
          </span>
        </div>
      ))}
    </div>
  );
}
