import type { AtWork, Chat, Containers, Provider, Servers } from "@/api/types";
import { shortName } from "@/lib/names";

/** One piece of what is held, as wide in the picture as it is large. */
export interface Piece {
  key: string;
  name: string;
  size: number;
  kind: Provider | "server" | "containers";
}

export interface Holds {
  /** The chat that is open: its agents and the servers that they have started, the largest first. */
  chat: Piece[];
  ofChat: number;
  /** All chats of the project, with what the person runs there and the containers. */
  ofProject: number;
  ofContainers: number;
}

const sum = (all: { size: number }[]) => all.reduce((sum, { size }) => sum + size, 0);

/** Containers belong to the folder and not to a chat: whoever has started one of them, all chats there use it. */
export function holdsOf({ runs, agents }: Servers, containers: Containers | undefined, chat: Chat): Holds {
  const nameOf = ({ memberId }: AtWork): Omit<Piece, "size"> | undefined => {
    const member = chat.members.find(({ id }) => id === memberId);
    return member && { key: memberId, name: shortName(member, chat.members), kind: member.provider };
  };
  const pieces: Piece[] = [
    ...agents.filter(({ chatId }) => chatId === chat.id).flatMap((one) => {
      const named = nameOf(one);
      return named ? [{ ...named, size: one.memory }] : [];
    }),
    ...runs.filter(({ chatId }) => chatId === chat.id).map(({ id, name, memory }): Piece => ({ key: id, name, size: memory, kind: "server" })),
  ];
  const ofContainers = (containers?.all ?? []).reduce((sum, { memory = 0 }) => sum + memory, 0);
  const all = [...agents, ...runs].reduce((sum, { memory }) => sum + memory, 0);
  return { chat: pieces.toSorted((a, b) => b.size - a.size), ofChat: sum(pieces), ofProject: all + ofContainers, ofContainers };
}

/** Those of one `docker compose` stand together, and what was started alone comes last. */
export function groupsOf({ all }: Containers): { name?: string; all: Containers["all"] }[] {
  const names = [...new Set(all.map(({ group }) => group))].toSorted((a, b) => Number(a === undefined) - Number(b === undefined));
  return names.map((name) => ({ name, all: all.filter(({ group }) => group === name) }));
}
