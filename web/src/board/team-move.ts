import { moveTeamCard } from "@/api/calls";
import { problemText } from "@/api/request";
import type { TeamBoard, TeamCard } from "@/api/types";
import { askAboutMine, putTeamCard } from "@/project/shelf";
import { hideNotice, showNotice } from "@/state/notice";
import { text } from "@/text";
import { NOWHERE, titleOfCard } from "./team";

const columnOf = (lane: string) => (lane === NOWHERE ? undefined : lane);

/** Is seen at once. If GitHub says no, the card is back where it was, with a word about it. */
async function put(board: string, card: TeamCard, column: string | undefined): Promise<boolean> {
  putTeamCard(board, card.id, column);
  try {
    await moveTeamCard(board, card.id, column ?? null);
    // Whatever was asked for in between may show it where it was.
    putTeamCard(board, card.id, column);
    void askAboutMine();
    return true;
  } catch (error) {
    putTeamCard(board, card.id, card.column);
    showNotice(text.actions.failed(problemText(error)));
    return false;
  }
}

/** Puts a card into another column on GitHub, and offers the way back. */
export async function moveOnBoard({ id }: TeamBoard, card: TeamCard, lane: string, name: string) {
  if (!(await put(id, card, columnOf(lane)))) return;
  const back = () => {
    hideNotice();
    void put(id, { ...card, column: columnOf(lane) }, card.column);
  };
  showNotice(text.board.put(titleOfCard(card), name), { label: text.actions.undo, run: back });
}
