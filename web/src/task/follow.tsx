import type { ReactNode } from "react";
import { cardOf, doingAfter } from "@/board/team";
import { moveOnBoard } from "@/board/team-move";
import { Tick } from "@/components/ui/tick";
import { MOVES } from "@/dialogs/sign-in-tasks";
import { useOverlay } from "@/lib/overlay";
import { useTaskText, useTeamBoard } from "@/project/shelf";
import { useWhose } from "@/project/whose";
import { setSettings, useSetting, yes } from "@/state/settings";
import { text } from "@/text";
import { firstTaskIn } from "./place";

const FOLLOWS = "movesOnBegin";

interface Follow {
  /** Stands over the field. Missing when there is nothing to move. */
  line?: ReactNode;
  /** The chat is there. */
  begun(): void;
}

const NOTHING: Follow = { begun: () => {} };

/**
 * A chat begins with a task that still stands before the column of what is being done, and its card can go there at the same moment.
 * The person says so once, on this very line, and until then nothing leaves the Mac.
 */
export function useFollow(words: string): Follow {
  const url = firstTaskIn(words);
  const { value: read } = useTaskText(url ?? "", url !== undefined);
  const stand = read && !read.task.over ? read.task.stands[0] : undefined;
  const { value: board } = useTeamBoard(stand?.board ?? "", useWhose() || "mine", stand !== undefined);
  const isOn = useSetting(FOLLOWS, yes);
  const { open } = useOverlay();
  if (!read || !stand || !board) return NOTHING;
  const card = cardOf(board, stand, read.task);
  const doing = doingAfter(board.columns, card.column);
  if (!doing) return NOTHING;
  const label = text.task.follow(read.task.number, doing.name);
  return {
    line: (
      <label className="flex min-h-control cursor-pointer items-center gap-2.5 px-3.5 text-small text-soft-foreground md:px-4">
        <Tick on={isOn} label={label} onChange={(on) => void setSettings({ [FOLLOWS]: on })} />
        <span className="min-w-0 wrap-anywhere">{label}</span>
      </label>
    ),
    begun() {
      if (isOn) void moveOnBoard(board, card, doing.id, doing.name, () => open("sign-in", MOVES));
    },
  };
}
