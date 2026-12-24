import type { Task } from "@/api/types";

/**
 * What a task wants, in one word. "failing", "changes" and "ready" are about a pull request that waits for somebody,
 * "asked" is one that waits for the person, "started" is an issue that something on the Mac belongs to already.
 */
export type TaskState = "asked" | "failing" | "changes" | "ready" | "started" | "going" | "review" | "open" | "draft" | "idle";

/** The most urgent first. */
const byUrgency: readonly TaskState[] = [
  "asked",
  "failing",
  "changes",
  "ready",
  "started",
  "going",
  "review",
  "open",
  "draft",
  "idle",
];

export function stateOf({ kind, asked, draft, review, checks, chats, trees, with: others }: Task): TaskState {
  if (kind === "issue") return chats.length + trees.length + others.length > 0 ? "started" : "idle";
  if (asked) return "asked";
  if (draft) return "draft";
  if (checks === "bad") return "failing";
  if (review === "CHANGES_REQUESTED") return "changes";
  if (checks === "going") return "going";
  // Where nobody has to look at it, good checks are enough.
  if (review === "APPROVED" || (review === undefined && checks === "good")) return "ready";
  return review === "REVIEW_REQUIRED" ? "review" : "open";
}

/** The most urgent first, and of equal ones the last that has changed. */
export function byWorth(tasks: Task[]): Task[] {
  const urgency = (task: Task) => byUrgency.indexOf(stateOf(task));
  return tasks.toSorted((a, b) => urgency(a) - urgency(b) || b.updatedAt.localeCompare(a.updatedAt));
}

/** Without issues whose pull request is there as well: it is the same work, and the pull request says how far it is. */
export function withoutTwins(tasks: Task[]): Task[] {
  const pulls = new Set(tasks.filter(({ kind }) => kind === "pull").map(({ number }) => number));
  return tasks.filter((task) => task.kind === "pull" || !task.with.some((number) => pulls.has(number)));
}
