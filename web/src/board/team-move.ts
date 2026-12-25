import { moveTeamCard } from "@/api/calls";
import { Problem, problemText } from "@/api/request";
import type { TeamBoard, TeamCard } from "@/api/types";
import { askAboutMine, putTeamCard } from "@/project/shelf";
import { hideNotice, showNotice } from "@/state/notice";
import { text } from "@/text";
import { NOWHERE, titleOfCard } from "./team";

const columnOf = (lane: string) => (lane === NOWHERE ? undefined : lane);

/** The columns belong to the view that is looked at. */
type Board = Pick<TeamBoard, "id" | "view">;

/** Is seen at once. If GitHub says no, the card is back where it was, with a word about it and with the way out if there is one. */
async function put(board: Board, card: TeamCard, column: string | undefined, askForRight: () => void): Promise<boolean> {
  putTeamCard(board.id, card.id, column);
  try {
    await moveTeamCard(board.id, board.view, card.id, column ?? null);
    // Whatever was asked for in between may show it where it was.
    putTeamCard(board.id, card.id, column);
    void askAboutMine();
    return true;
  } catch (error) {
    putTeamCard(board.id, card.id, card.column);
    const mayNot = error instanceof Problem && error.code === "may_not_move";
    showNotice(
      text.actions.failed(problemText(error)),
      mayNot ? { label: text.tasks.allowMoves, run: () => (hideNotice(), askForRight()) } : undefined,
    );
    return false;
  }
}

/** Puts a card into another column on GitHub, and offers the way back. `askForRight` gets `gh` the right to do it. */
export async function moveOnBoard(board: Board, card: TeamCard, lane: string, name: string, askForRight: () => void) {
  if (!(await put(board, card, columnOf(lane), askForRight))) return;
  const back = () => {
    hideNotice();
    void put(board, { ...card, column: columnOf(lane) }, card.column, askForRight);
  };
  showNotice(text.board.put(titleOfCard(card), name), { label: text.actions.undo, run: back });
}
