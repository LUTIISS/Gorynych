import { useLocation } from "wouter";
import type { Task } from "@/api/types";
import { added } from "@/overview/lines";
import { data } from "@/state/data";
import { editNewChat, inProject, newChatDraft } from "@/state/new-chat";
import { taskAddressIn } from "@/task/place";
import { placeOfTask } from "@/task/where";
import { text } from "@/text";

interface Beginning {
  /** Missing when the person chooses it in the form. */
  projectId?: string;
  /** A working copy. */
  folder?: string;
  /** What the first message says. Words that were typed there before stay. */
  words?: string;
}

/** To the form of a new chat, with everything that is known already filled in. */
export function useBeginChat(): (beginning: Beginning) => void {
  const [, navigate] = useLocation();
  return ({ projectId, folder, words }) => {
    const before = newChatDraft.get().words;
    // Whoever begins it from the page of a project means that one, wherever the task would lie otherwise.
    const place = projectId && { ...inProject(projectId, folder), newCopy: undefined, placedFor: taskAddressIn(words ?? "") };
    editNewChat({ ...place, words: words ? added(before, words) : before });
    navigate(projectId ? `/new?project=${encodeURIComponent(projectId)}` : "/new");
  };
}

/** What is said to an agent about a task. */
export const takeWords = ({ number, title, url }: Task) => text.tasks.take(number, title, url);

/** The same for a task, in the project and the working copy where it belongs. */
export function useBeginTask(): (task: Task) => void {
  const begin = useBeginChat();
  return (task) => begin({ ...placeOfTask(task, data.get().projects), words: takeWords(task) });
}
