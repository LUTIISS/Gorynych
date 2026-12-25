import { takeTask } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Task } from "@/api/types";
import { askAboutMine, putPerson } from "@/project/shelf";
import { hideNotice, showNotice } from "@/state/notice";
import { text } from "@/text";

/** An issue that is open and not on the person yet. A pull request belongs to whoever has opened it. */
export const canTake = ({ kind, over, assignees }: Task, me: string | undefined): me is string =>
  me !== undefined && kind === "issue" && !over && !assignees.includes(me);

async function put(task: Task, me: string, isTheirs: boolean): Promise<boolean> {
  putPerson(task.url, me, isTheirs);
  try {
    await takeTask(task.url, isTheirs);
    // Whatever was asked for in between may say it as it was.
    putPerson(task.url, me, isTheirs);
    void askAboutMine();
    return true;
  } catch (error) {
    putPerson(task.url, me, !isTheirs);
    showNotice(text.actions.failed(problemText(error)));
    return false;
  }
}

/** Puts the person on a task on GitHub, and offers the way back. */
export async function take(task: Task, me: string) {
  if (!(await put(task, me, true))) return;
  const back = () => {
    hideNotice();
    void put(task, me, false);
  };
  showNotice(text.task.taken(task.number), { label: text.actions.undo, run: back });
}
