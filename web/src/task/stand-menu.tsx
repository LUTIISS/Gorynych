import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type { Stand, Task } from "@/api/types";
import { cardOf } from "@/board/team";
import { useMoveCard } from "@/board/use-move-card";
import { Button } from "@/components/ui/button";
import { menuItem, menuPanel } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { keepOff } from "@/lib/windows";
import { useTeamBoard } from "@/project/shelf";
import { StandDot, StandSign } from "@/project/stands";
import { useWhose } from "@/project/whose";
import { text } from "@/text";

/** Where a task stands on one of its boards. As soon as the columns of that board are known, a press puts it into another one. */
export function StandMenu({ task, stand }: { task: Task; stand: Stand }) {
  // The same answer as the board itself has, so what is moved in one place is moved in both.
  const { value: board } = useTeamBoard(stand.board, useWhose() || "mine", true);
  const { move, question } = useMoveCard(board);
  if (!board) return <StandSign stand={stand} className="min-h-control px-1 text-small" />;
  const card = cardOf(board, stand, task);
  const column = board.columns.find(({ id }) => id === card.column);
  const name = column?.name ?? text.team.noColumn;
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button size="compact" aria-label={text.task.standsIn(name, board.title)} title={board.title} className="max-w-full min-w-0">
            <StandDot color={column?.color} />
            <span className="truncate">{name}</span>
            <ChevronDown className="text-muted-foreground" />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="start" sideOffset={4} collisionPadding={keepOff(8)} className={cn(menuPanel, "min-w-56")}>
            <DropdownMenu.RadioGroup
              value={column?.id}
              onValueChange={(id) => {
                const lane = board.columns.find((one) => one.id === id);
                if (lane && lane.id !== card.column) move(card, lane);
              }}
            >
              {board.columns.map((one) => (
                <DropdownMenu.RadioItem key={one.id} value={one.id} className={menuItem}>
                  <StandDot color={one.color} />
                  <span className="min-w-0 flex-1 wrap-anywhere">{one.name}</span>
                  <Check aria-hidden="true" className={cn("text-primary-text", one.id !== column?.id && "invisible")} />
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {question}
    </>
  );
}
