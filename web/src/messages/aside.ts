import type { ChatEvent, Member } from "@/api/types";
import type { Round, Thread } from "@/thread/rounds";

/** As the core calls actions that change files, in both languages: an old chat keeps the words it was written with. */
const WRITES = ["Правка", "Новый файл", "Edit", "New file"];
const COMMANDS = ["Команда", "Command"];

/** What goes aside when the chat goes on from another place. */
export interface Aside {
  /** They are in the middle of an answer that belongs to it, and are stopped. */
  stops: Member[];
  /** What was changed there. Nobody takes it back. */
  files: string[];
  /** Commands may have changed other files, and nobody knows which. */
  hasCommands: boolean;
  /** Messages after the first one. */
  later: number;
}

/** Something that has changed a file. */
export const hasWritten = ({ body }: ChatEvent) => body.kind === "tool" && !body.failed && WRITES.includes(body.name);

const isMessage = (part: Thread["parts"][number]): part is Round & { question: ChatEvent } =>
  part.type === "round" && part.question !== undefined;

/** `memberId`: only the answer of this one to the message, and everything after it. Otherwise the message itself too. */
export function asideOf(thread: Thread, members: Member[], seq: number, memberId?: string): Aside {
  const rounds = thread.parts.filter(isMessage).filter(({ question }) => question.seq >= seq);
  const lanes = rounds.flatMap(({ question, lanes }) =>
    lanes.filter((lane) => question.seq > seq || memberId === undefined || lane.memberId === memberId),
  );
  // What the person has changed by hand since then stands between the messages.
  const byHand = thread.parts.flatMap((part) => (part.type === "remark" && part.event.seq > seq ? [part.event] : []));
  const files = new Set<string>();
  let hasCommands = false;
  for (const event of [...lanes.flatMap(({ events }) => events), ...byHand]) {
    const { body } = event;
    if (body.kind !== "tool" || body.failed) continue;
    if (hasWritten(event)) body.title.split(", ").forEach((file) => files.add(file));
    hasCommands ||= COMMANDS.includes(body.name);
  }
  const isIn = ({ id, state }: Member) => state !== "idle" && lanes.some((lane) => lane.memberId === id && thread.at[id]?.lanes.includes(lane));
  const later = rounds.filter(({ question }) => question.seq > seq && question.body.kind === "user").length;
  return { stops: members.filter(isIn), files: [...files], hasCommands, later };
}
