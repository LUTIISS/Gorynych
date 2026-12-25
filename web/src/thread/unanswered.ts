import type { ChatEvent } from "@/api/types";

/** Nobody is silent for so long before the first word to a message that is theirs. */
const SILENT = 60 * 60_000;

/** What a member has to answer, counted by messages and by turns. */
interface Debt {
  /** Messages that have had no turn yet, the oldest first. True: it came while the member was at work, and is next. */
  open: boolean[];
  /** So many of them were there already when the last turn ended. */
  left: number;
  endedAt: number;
  /** Behind each of these came another message for this member alone, and the member had not said a word yet. */
  passed: number[];
  /** The last thing about this member is this message. */
  fresh?: number;
  isAtWork: boolean;
  /** The last turn was stopped and nothing waits. What the member still says is about the same message. */
  goesOn: boolean;
}

/**
 * Messages that never got a turn, for every member. In a chat of ours each gets one, in the order in which they were said. In a terminal
 * some get none: a command like `/model`, a message that was stopped before the first word, the first of two that were said at one go.
 * A chat that comes from there has such messages, and every answer behind one of them would stand under the message before its own.
 *
 * One that was passed over is such a message, because a member is given the next one when it is through with the last. There was a time when
 * messages stood in the chat while they waited: then there are as many turns as messages, and all of them were answered.
 */
export function unanswered(events: readonly ChatEvent[]): Map<string, Set<number>> {
  const debts = new Map<string, Debt>();
  const found = new Map<string, Set<number>>();

  const settle = (memberId: string, debt: Debt) => {
    found.set(memberId, new Set([...(found.get(memberId) ?? []), ...debt.passed]));
    debt.passed = [];
  };

  /** Something comes from the member, or to it. */
  const debtOf = (memberId: string, at: string): Debt => {
    const debt = debts.get(memberId) ?? { open: [], left: 0, endedAt: 0, passed: [], isAtWork: false, goesOn: false };
    debts.set(memberId, debt);
    // By the count something was left to answer, and the member has done nothing for an hour: there was nothing left.
    if (debt.left > 0 && !debt.isAtWork && Date.parse(at) - debt.endedAt > SILENT) {
      settle(memberId, debt);
      debt.open.splice(0, debt.left);
      debt.left = 0;
    }
    return debt;
  };

  for (const { seq, at, memberId, body } of events) {
    if (body.kind === "user" || body.kind === "relay") {
      const to = new Set(body.to);
      for (const id of to) {
        const debt = debtOf(id, at);
        debt.open.push(debt.isAtWork);
        if (debt.isAtWork) continue;
        if (debt.fresh !== undefined && to.size === 1) debt.passed.push(debt.fresh);
        debt.fresh = seq;
        debt.goesOn = false;
      }
      continue;
    }
    if (memberId === undefined || body.kind === "ask_done") continue;
    const debt = debtOf(memberId, at);
    debt.fresh = undefined;
    debt.isAtWork = body.kind !== "turn";
    if (body.kind === "read" && body.during !== undefined) {
      // Read into an answer, a message shares the turn of the one before it.
      debt.open.shift();
      debt.passed = debt.passed.filter((one) => one !== body.during);
    }
    if (body.kind !== "turn") continue;
    if (!debt.goesOn) debt.open.shift();
    debt.goesOn = body.status === "stopped" && !debt.open.includes(true);
    debt.left = debt.open.length;
    debt.endedAt = Date.parse(at);
    if (debt.left === 0) debt.passed = [];
  }
  for (const [memberId, debt] of debts) settle(memberId, debt);
  return found;
}
