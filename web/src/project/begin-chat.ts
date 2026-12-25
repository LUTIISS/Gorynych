import { useLocation } from "wouter";
import { added } from "@/overview/lines";
import { editNewChat, inProject, newChatDraft } from "@/state/new-chat";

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
    editNewChat({ ...(projectId && inProject(projectId, folder)), words: words ? added(before, words) : before });
    navigate(projectId ? `/new?project=${encodeURIComponent(projectId)}` : "/new");
  };
}
