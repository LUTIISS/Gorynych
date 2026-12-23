import { createContext, use, useMemo } from "react";
import type { Chat, Member } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { cn } from "@/lib/cn";
import { accountLabel, shortName } from "@/lib/names";
import { useData } from "@/state/data";
import type { Data } from "@/state/reduce";
import { providerNames, text } from "@/text";

interface People {
  chat: Chat;
  /** Undefined for those who have left. */
  member(id: string): Member | undefined;
  /** The shortest name that tells one from the others in this chat. */
  name(id: string): string;
  person(id: string): Data["people"][string] | undefined;
}

const PeopleContext = createContext<People | null>(null);

export function usePeople(): People {
  const people = use(PeopleContext);
  if (!people) throw new Error("usePeople needs a chat around it");
  return people;
}

export function PeopleOfChat({ chat, children }: { chat: Chat; children: React.ReactNode }) {
  const known = useData((data) => data.people);
  const people = useMemo<People>(() => {
    const person = (id: string) => chat.members.find((member) => member.id === id) ?? known[id];
    return {
      chat,
      person,
      member: (id) => chat.members.find((member) => member.id === id),
      name(id) {
        const found = person(id);
        return found ? shortName(found, chat.members) : text.chat.gone;
      },
    };
  }, [chat, known]);
  return <PeopleContext value={people}>{children}</PeopleContext>;
}

/** The mark, the provider and, quieter, the name of the account. */
export function MemberName({ id, busy, className }: { id: string; busy?: boolean; className?: string }) {
  const { person } = usePeople();
  const found = person(id);
  if (!found) return <span className={cn("truncate font-medium", className)}>{text.chat.gone}</span>;
  const account = accountLabel(found);
  return (
    <span className={cn("flex min-w-0 items-center gap-2", className)}>
      <ProviderMark provider={found.provider} busy={busy} />
      <span className="min-w-0 truncate">
        <span className="font-semibold">{providerNames[found.provider]}</span>
        {account ? <span className="text-muted-foreground"> {account}</span> : null}
      </span>
    </span>
  );
}
