import { useLocation } from "wouter";
import type { Chat, Worktrees, Worktree } from "@/api/types";
import { placeOf } from "@/lib/chats";
import { chatAddress } from "@/lib/windows";
import { added } from "@/overview/lines";
import { usePlace } from "@/overview/context";
import { useBeginChat } from "@/project/begin-chat";
import { keepDraft, readDraft } from "@/state/drafts";
import { text } from "@/text";

/** Whoever has worked there last knows best what is worth saving. The words wait in the field, and nothing is sent by itself. */
export function useAskToSave() {
  const { project } = usePlace();
  const begin = useBeginChat();
  const [, navigate] = useLocation();
  return ({ path, branch }: Worktree, { server }: Worktrees, chats: readonly Chat[]) => {
    const words = text.worktrees.pleaseSave(branch, server);
    const open = chats.filter((chat) => placeOf(chat) === "chats");
    const last = open.toSorted((one, other) => one.updatedAt.localeCompare(other.updatedAt)).at(-1);
    if (!last) return begin({ projectId: project.id, folder: path, words });
    keepDraft(last.id, added(readDraft(last.id), words));
    navigate(chatAddress(last.id));
  };
}
