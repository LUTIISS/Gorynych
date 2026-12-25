import type { Account, Chat, Copies, Health, Outside, Room, Running } from "@/api/types";

/** What wants a hand, the most urgent first. Whatever runs as it should is not here. */
export type Want =
  | { kind: "room"; left: number }
  | { kind: "memory"; resting: number; size: number }
  | { kind: "silent"; program: Running; since: string }
  | { kind: "address" }
  | { kind: "copies"; problem: string }
  | { kind: "account"; account: Account }
  | { kind: "login" };

interface Known {
  health: Health;
  room?: Room;
  accounts: Account[];
  chats: Chat[];
  outside?: Outside;
  copies?: Copies;
  /** Something waits for this Mac to be there by itself, and after a restart nobody would open the app. */
  staysClosed?: boolean;
}

/** One that nobody has ever signed in to is nobody's trouble. */
const isUsed = ({ id }: Account, chats: Chat[]) =>
  chats.some((chat) => !chat.deletedAt && !chat.archived && chat.members.some(({ accountId }) => accountId === id));

const sum = (programs: Running[]) => programs.reduce((all, { memory }) => all + memory, 0);

/** Those that have finished and only wait. The last one of them says when all are closed. */
export function resting(programs: Running[]) {
  const all = programs.filter(({ restsUntil }) => restsUntil !== undefined);
  const until = all.map(({ restsUntil }) => restsUntil!).toSorted().at(-1);
  return { all, size: sum(all), until };
}

export const busy = (programs: Running[]) => programs.filter(({ restsUntil }) => restsUntil === undefined);

export function wantsOf({ health: { programs, isTight }, room, accounts, chats, outside, copies, staysClosed }: Known): Want[] {
  const { all, size } = resting(programs);
  return [
    ...(room ? [{ kind: "room", left: room.left } as const] : []),
    // Only when there is something of ours that one can do about it.
    ...(isTight && all.length > 0 ? [{ kind: "memory", resting: all.length, size } as const] : []),
    ...programs.flatMap((program): Want[] => (program.silentSince ? [{ kind: "silent", program, since: program.silentSince }] : [])),
    ...(outside?.step === "broken" ? [{ kind: "address" } as const] : []),
    ...(copies?.problem ? [{ kind: "copies", problem: copies.problem } as const] : []),
    ...accounts
      .filter((account) => account.status === "signed_out" && isUsed(account, chats))
      .map((account) => ({ kind: "account", account }) as const),
    ...(staysClosed ? [{ kind: "login" } as const] : []),
  ];
}
