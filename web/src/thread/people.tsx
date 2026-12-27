import { createContext, use, useMemo } from "react";
import type { Chat, Former, Member } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { cn } from "@/lib/cn";
import { accountLabel, shortName } from "@/lib/names";
import { providerNames, text } from "@/text";

interface People {
  chat: Chat;
  /** Undefined for those who have left. */
  member(id: string): Member | undefined;
  /** The shortest name that tells one from the others in this chat. */
  name(id: string): string;
  /** Also those who have left. */
  person(id: string): Member | Former | undefined;
}

const PeopleContext = createContext<People | null>(null);

export function usePeople(): People {
  const people = use(PeopleContext);
  if (!people) throw new Error("usePeople needs a chat around it");
  return people;
}

/**
 * A chat without what every word in it changes: who is at work and with which model, what waits, what is unread. For as long as the rest of it is
 * the same, a round that is over is the same as well.
 */
export const atRest = (chat: Chat): Chat => ({
  ...chat,
  rev: 0,
  updatedAt: chat.createdAt,
  unread: false,
  outcome: undefined,
  line: undefined,
  held: undefined,
  stands: undefined,
  yours: undefined,
  members: chat.members.map((member) => ({ ...member, state: "idle", queued: 0, suggestion: undefined, works: undefined, keeps: undefined, later: undefined })),
});

export function PeopleOfChat({ chat, children }: { chat: Chat; children: React.ReactNode }) {
  const people = useMemo<People>(() => {
    const everybody = [...chat.members, ...(chat.former ?? [])];
    const person = (id: string) => everybody.find((one) => one.id === id);
    return {
      chat,
      person,
      member: (id) => chat.members.find((member) => member.id === id),
      name(id) {
        const found = person(id);
        return found ? shortName(found, everybody) : text.chat.gone;
      },
    };
  }, [chat]);
  return <PeopleContext value={people}>{children}</PeopleContext>;
}

/**
 * The mark, the provider and, quieter, the name of the account. In a narrow head there is no room for that beside the model, and where nobody else is
 * of the same program it tells nobody apart. So there only those who listen hear it.
 */
export function MemberName({ id, busy, className }: { id: string; busy?: boolean; className?: string }) {
  const { person, name } = usePeople();
  const found = person(id);
  if (!found) return <span className={cn("truncate font-medium", className)}>{text.chat.gone}</span>;
  const account = accountLabel(found);
  const isAlone = name(id) === providerNames[found.provider];
  return (
    <span className={cn("flex min-w-0 items-center gap-2", className)}>
      <ProviderMark provider={found.provider} busy={busy} />
      <span className="min-w-0 truncate">
        <span className="font-semibold">{providerNames[found.provider]}</span>
        {account ? <span className={cn("text-muted-foreground", isAlone && "@max-sm:sr-only")}> {account}</span> : null}
      </span>
    </span>
  );
}
