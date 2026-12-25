import { useCallback, useState } from "react";
import type { TeamBoard, TeamCard } from "@/api/types";
import { Confirm } from "@/components/ui/dialog";
import { useOverlay } from "@/lib/overlay";
import { MOVES } from "@/dialogs/sign-in-tasks";
import { setSettings, useSetting, yes } from "@/state/settings";
import { text } from "@/text";
import { type Lane, titleOfCard } from "./team";
import { moveOnBoard } from "./team-move";

export const nameOfLane = ({ name }: Pick<Lane, "name">) => name ?? text.team.noColumn;

type Where = Pick<Lane, "id" | "name">;

/** Puts cards of a board into other columns. Before the first one the person is asked, because the whole team sees it. */
export function useMoveCard(board: Pick<TeamBoard, "id" | "view" | "title"> | undefined) {
  /** The person has been told once what it means, and has said yes. */
  const isTold = useSetting("movesCards", yes);
  const [asked, setAsked] = useState<{ card: TeamCard; lane: Where }>();
  const { open } = useOverlay();
  const go = useCallback(
    (card: TeamCard, lane: Where) => {
      if (board) void moveOnBoard(board, card, lane.id, nameOfLane(lane), () => open("sign-in", MOVES));
    },
    [board, open],
  );
  const move = useCallback(
    (card: TeamCard, lane: Where) => (isTold ? go(card, lane) : setAsked({ card, lane })),
    [isTold, go],
  );
  const question = (
    <Confirm
      open={asked !== undefined}
      onClose={() => setAsked(undefined)}
      title={text.team.ask}
      text={asked && board ? text.team.askText(titleOfCard(asked.card), nameOfLane(asked.lane), board.title) : ""}
      action={text.team.move}
      isMild
      onConfirm={async () => {
        if (!asked) return;
        void setSettings({ movesCards: true });
        go(asked.card, asked.lane);
      }}
    />
  );
  return { move, question };
}
