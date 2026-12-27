import type { Account, Member, Mind, Provider } from "@/api/types";
import { useData } from "@/state/data";
import { readMinds, useMindOf } from "@/state/minds";
import { useSetting } from "@/state/settings";
import { type Minds, NOTHING, type Program, thinks, type Thinks } from "./mind";

/** Somebody for whom a model is chosen: a member of a chat, a subscription in a form, or everybody of a program. */
export interface Subject {
  /** Of the member, of the subscription, or the program itself. */
  id: string;
  name: string;
  program: Program;
  /** The program is being asked right now what it has. */
  isAsked: boolean;
  /** What is chosen for this one. */
  own: Mind;
  /** What this one does otherwise. */
  usual: Mind;
  /** What its conversation goes on with (api/types.ts). */
  keeps?: Mind;
  now: Thinks;
}

interface Whose {
  id: string;
  name: string;
  provider: Provider;
  account: Account | undefined;
  own: Mind;
  keeps?: Mind;
}

export function subjectOf({ id, name, provider, account, own, keeps }: Whose, minds: Minds): Subject {
  const program: Program = account ?? { provider, models: [] };
  const usual = minds[provider] ?? NOTHING;
  return { id, name, program, isAsked: account?.status === "checking", own, usual, keeps, now: thinks(program, own, usual, keeps) };
}

export const useMinds = (): Minds => useSetting("minds", readMinds);

/** Members of a chat as they are for its next message. */
export function useSubjects(members: Member[], name: (id: string) => string): Subject[] {
  const accounts = useData((data) => data.accounts);
  const minds = useMinds();
  const mindOf = useMindOf();
  return members.map((member) => {
    const account = accounts.find(({ id }) => id === member.accountId);
    return subjectOf({ id: member.id, name: name(member.id), provider: member.provider, account, own: mindOf(member), keeps: member.keeps }, minds);
  });
}
