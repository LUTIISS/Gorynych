import { ArrowUp, Copy, ListEnd, MessagesSquare, RemoveFormatting } from "lucide-react";
import type { ReactNode } from "react";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { type MenuAction, MoreButton } from "@/components/ui/menu";
import { Tip } from "@/components/ui/tooltip";
import { copyBoth } from "@/lib/clipboard";
import { cn } from "@/lib/cn";
import { copyWithWord } from "@/lib/copy";
import { usePeople } from "@/thread/people";
import type { Lane, Round } from "@/thread/rounds";
import { text } from "@/text";
import { isAnswered, outcomeOf, saidIn, wholeRound } from "./copies";
import { bare, formatted } from "./written";

/** Around everything that was said, and what can be done with it. */
export const saidGroup = "group/said";

/** It comes with the mouse and with the focus. A finger has nothing to hover with, so there it always stays. */
const shy = cn(
  "opacity-0 transition-opacity duration-150 pointer-coarse:opacity-100 has-[[data-state=open]]:opacity-100",
  "group-hover/said:opacity-100 group-has-[:focus-visible]/said:opacity-100",
);

/** What stands in its place gives way, and is back afterwards. */
const yields = cn(
  "transition-opacity duration-150 pointer-fine:group-hover/said:opacity-0",
  "pointer-fine:group-has-[:focus-visible]/said:opacity-0 pointer-fine:group-has-[button[data-state=open]]/said:opacity-0",
);

const small = "size-7 pointer-coarse:size-control [&_svg]:size-4";

/** The question with every answer to it. Only when there is one. */
function useRoundCopy(round: Round): MenuAction[] {
  const { name } = usePeople();
  if (!isAnswered(round)) return [];
  const label = text.said.round(round.lanes.filter(saidIn).length);
  return [{ label, icon: MessagesSquare, run: () => void copyWithWord(wholeRound(round, name)) }];
}

interface AnswerActsProps {
  lane: Lane;
  round: Round;
  /** At the last answers they are always in sight. */
  stays: boolean;
}

/** Under an answer that is over, where one has come to its end. The place is kept, so nothing moves when they come. */
export function AnswerActs({ lane, round, stays }: AnswerActsProps) {
  const who = usePeople().name(lane.memberId);
  const withQuestion = useRoundCopy(round);
  const words = saidIn(lane);
  if (!words) return null;
  const outcome = outcomeOf(lane);
  const other: MenuAction[] = [
    { label: text.said.bare, icon: RemoveFormatting, run: () => void copyWithWord(bare(words)) },
    ...(outcome
      ? [{ label: text.said.outcome, icon: ListEnd, run: () => void copyWithWord({ text: outcome, html: formatted(outcome) }) }]
      : []),
    ...withQuestion,
  ];
  return (
    <div className={cn("-mx-1.5 -mt-0.5 -mb-1.5 flex items-center pointer-coarse:-mx-3.5 pointer-coarse:-my-2.5", !stays && shy)}>
      <Tip label={text.said.copy} inRow>
        <CopyButton
          value={() => copyBoth({ text: words, html: formatted(words) })}
          label={text.said.copyAnswer(who)}
          className={small}
        />
      </Tip>
      <MoreButton label={text.said.actsOfAnswer(who)} groups={[other]} align="start" className={small} />
      {/* The scroll of the chat listens to it, and marks what is longer than the view (src/thread/along.ts) */}
      <Button
        variant="ghost"
        size="compact"
        data-to-beginning
        aria-label={text.said.toBeginningOf(who)}
        className="hidden h-7 gap-1 px-2 text-muted-foreground group-data-tall/said:inline-flex pointer-coarse:h-control [&_svg]:size-4"
      >
        <ArrowUp />
        {text.said.toBeginning}
      </Button>
    </div>
  );
}

interface MessageActsProps {
  words: string;
  round: Round;
  /** When it was said. It stands where they come. */
  children: ReactNode;
}

/** In the corner of one's own message. On a phone it is one button beside the time, because the words need the room. */
export function MessageActs({ words, round, children }: MessageActsProps) {
  const withAnswers = useRoundCopy(round);
  const copy: MenuAction = { label: text.said.copyMine, icon: Copy, run: () => void copyWithWord(words) };
  const groups = [[...(words ? [copy] : []), ...withAnswers]].filter((group) => group.length > 0);
  if (groups.length === 0) return children;
  return (
    <span className="relative flex items-center justify-end pointer-fine:min-w-14">
      <span className={yields}>{children}</span>
      <span
        className={cn(
          "absolute -end-1.5 flex items-center pointer-coarse:static pointer-coarse:-my-2.5 pointer-coarse:-ms-2 pointer-coarse:-me-3.5",
          shy,
        )}
      >
        {words ? (
          <Tip label={text.said.copy} inRow>
            <CopyButton value={words} label={text.said.copyMine} className={cn(small, "pointer-coarse:hidden")} />
          </Tip>
        ) : null}
        <MoreButton label={text.said.actsOfMine} groups={groups} className={small} />
      </span>
    </span>
  );
}
