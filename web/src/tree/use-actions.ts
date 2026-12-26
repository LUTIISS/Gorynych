import { AtSign, Copy, FolderSearch, MessageSquare, MessageSquarePlus } from "lucide-react";
import { useLocation, useRoute } from "wouter";
import { openPaperOnMac } from "@/api/calls";
import { problemText } from "@/api/request";
import type { FileState, Hand, PaperKind, Project } from "@/api/types";
import type { MenuGroups } from "@/components/ui/menu";
import { copyWithWord } from "@/lib/copy";
import { chatAddress, inApp } from "@/lib/windows";
import type { Wanted } from "@/papers/desk";
import { useOpenPaper } from "@/papers/use-open";
import { inFoldersOf } from "@/papers/whose";
import { useBeginChat } from "@/project/begin-chat";
import { titleOf } from "@/state/chat-actions";
import { data } from "@/state/data";
import { intoField, useHasField } from "@/state/field";
import { showNotice } from "@/state/notice";
import { text } from "@/text";
import type { TreePlace } from "./state";

/** A file or a folder of the tree. */
export interface Lying {
  /** The way to it from the uppermost folder. */
  way: string;
  name: string;
  kind: PaperKind;
  state?: FileState;
  secret?: boolean;
  by?: Hand;
}

/** What can be done with what lies in the tree. `top` is the uppermost folder. */
export function useLyingActions({ projectId, at, project }: TreePlace & { project: Project }, top: string) {
  const [, open] = useRoute("/chat/:id");
  const [, navigate] = useLocation();
  const begin = useBeginChat();
  const hasField = useHasField();
  const chat = data.get().chats.find(({ id }) => id === open?.id);
  // A chat may look at the folder of its project and at its own working copy. Everything else belongs to the project.
  const isIts = chat?.projectId === projectId && (at === undefined || at === chat.folder);
  const whose = chat && isIts ? chat.id : inFoldersOf(projectId);
  const lay = useOpenPaper(chat?.id ?? whose);

  const wanted = ({ way, name, kind }: Lying): Wanted => ({ path: `${top}/${way}`, name, kind, whose, fromFolder: true });
  const show = (one: Lying) => {
    if (one.secret) return showNotice(text.papers.why.secret.join(". "));
    lay(wanted(one));
  };
  /** As agents understand it: from the folder in which they work. */
  const toMessage = ({ way, kind }: Lying) => {
    const inIts = isIts && (at ?? project.path) === (chat?.folder ?? project.path);
    const words = `\`${inIts || !chat ? way : `${top}/${way}`}${kind === "folder" ? "/" : ""}\` `;
    if (hasField) intoField(words, undefined, true);
    else begin({ projectId, folder: at, words });
  };
  const menuOf = (one: Lying): MenuGroups => {
    const words = text.tree;
    const from = one.by && data.get().chats.find(({ id }) => id === one.by!.chatId);
    const path = `${top}/${one.way}`;
    const onMac = () => {
      openPaperOnMac(whose, path, true).catch((error: unknown) => showNotice(text.papers.failed(problemText(error))));
    };
    return [
      [
        hasField
          ? { label: words.toMessage, icon: AtSign, run: () => toMessage(one), takesFocus: true }
          : { label: words.toNewChat, icon: MessageSquarePlus, run: () => toMessage(one) },
        ...(from ? [{ label: words.toChat(titleOf(from)), icon: MessageSquare, run: () => navigate(chatAddress(from.id)) }] : []),
      ],
      [
        { label: text.papers.copyPath, icon: Copy, run: () => void copyWithWord(path) },
        ...(inApp() && one.state !== "gone" ? [{ label: text.papers.inFinder, icon: FolderSearch, run: onMac }] : []),
      ],
    ];
  };
  return { whose, deskOf: chat?.id ?? whose, wanted, open: lay, show, toMessage, menuOf };
}
