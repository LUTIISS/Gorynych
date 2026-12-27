import type { Member } from "@/api/types";
import { text } from "@/text";
import { type Thinks, wordsOf, worksWith } from "./mind";
import type { Subject } from "./subject";

/** What is said of a change: only the level when the model stays. */
function between(now: Thinks, next: Thinks): [now: string, next: string] | undefined {
  const [before, after] = [wordsOf(now), wordsOf(next)];
  if (before === "" || after === "" || before === after) return undefined;
  return now.name === next.name && now.level && next.level ? [now.level.name, next.level.name] : [before, after];
}

/** An answer goes on with what it was begun with. Whoever has chosen something else meanwhile reads here when it counts. */
export function LaterLine({ members, minds }: { members: Member[]; minds: Subject[] }) {
  const late = minds.flatMap((subject) => {
    const member = members.find(({ id, later }) => later && id === subject.id);
    return member ? [{ subject, change: member.works && between(worksWith(subject.program, member.works), subject.now) }] : [];
  });
  if (late.length === 0) return null;
  const others = late.filter(({ change }) => !change).map(({ subject }) => subject.name);
  const said = [
    ...late.flatMap(({ subject, change }) => (change ? [text.mind.later(subject.name, ...change)] : [])),
    ...(others.length > 0 ? [text.mode.later(others)] : []),
  ];
  return (
    <div role="status" className="px-3.5 text-small text-pretty text-muted-foreground md:px-4">
      {said.map((one) => (
        <p key={one}>{one}</p>
      ))}
    </div>
  );
}
