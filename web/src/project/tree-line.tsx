import { Copy, FolderSearch, GitBranch, MessageSquarePlus } from "lucide-react";
import type { Chat, Project, Tree } from "@/api/types";
import { StatusSlot } from "@/components/chat-status";
import type { MenuGroups } from "@/components/ui/menu";
import { working } from "@/lib/chats";
import { copyWithWord } from "@/lib/copy";
import { shortName } from "@/lib/names";
import { shortPath } from "@/lib/path";
import { inApp, isAlone } from "@/lib/windows";
import { usePlace } from "@/overview/context";
import { Row } from "@/overview/row";
import { reveal } from "@/project/actions";
import { useBeginChat } from "@/project/begin-chat";
import { useData } from "@/state/data";
import { text } from "@/text";

export const branchOf = ({ branch }: Tree) => branch ?? text.trees.noBranch;

/** How far it is from being done with, in words. The other side is only named when there is a difference. */
export function treeWords({ changed, ahead, behind, gone, main }: Tree): string {
  const words = text.trees;
  if (gone) return words.gone;
  return [
    main ? words.isMain : undefined,
    changed > 0 ? words.changed(changed) : words.clean,
    ahead ? words.ahead(ahead) : undefined,
    behind ? words.behind(behind) : undefined,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * The folder of the project among its working copies. It may be one of the others and not the main one, and the disk may call it another
 * way than the project does: /tmp is a link.
 */
export const ownOf = <T extends Tree>(trees: readonly T[], { path }: Project): T | undefined =>
  trees.find((tree) => tree.path === path) ?? trees.find(({ main }) => main);

/** Chats of a project that work in this very folder. Those that name none work in the folder of the project. */
export const chatsAt = (chats: readonly Chat[], project: Project, path: string | undefined) =>
  chats.filter((chat) => chat.projectId === project.id && !chat.deletedAt && (chat.folder ?? project.path) === path);

export function useChatsAt(path: string | undefined) {
  const { project } = usePlace();
  return chatsAt(useData((data) => data.chats), project, path);
}

export const useChatsIn = ({ path }: Tree) => useChatsAt(path);

export function useTreeMenu(tree: Tree): MenuGroups {
  const { project } = usePlace();
  const begin = useBeginChat();
  const words = text.trees;
  const newChat = {
    label: words.newChat,
    icon: MessageSquarePlus,
    run: () => begin({ projectId: project.id, folder: tree.main ? undefined : tree.path }),
  };
  return [
    [
      ...(tree.gone || isAlone() ? [] : [newChat]),
      ...(!tree.gone && inApp()
        ? [{ label: text.projects.reveal, icon: FolderSearch, run: () => void reveal(project.id, tree.path) }]
        : []),
      { label: words.copyPath, icon: Copy, run: () => void copyWithWord(tree.path) },
    ],
  ];
}

/** A working copy in two lines: its branch and who is at work there, and what is not done with yet. */
export function TreeLine({ tree }: { tree: Tree }) {
  const groups = useTreeMenu(tree);
  const chats = useChatsIn(tree);
  const busy = chats.flatMap(working);
  const names = [...new Set(chats.flatMap((chat) => working(chat).map((member) => shortName(member, chat.members))))];
  return (
    <Row
      mark={<GitBranch aria-hidden="true" className="text-muted-foreground" />}
      menu={{ label: text.trees.actions(branchOf(tree)), groups }}
    >
      <div title={shortPath(tree.path)}>
        <p className="flex min-w-0 items-center gap-2">
          <span className="truncate">{branchOf(tree)}</span>
          {busy.length > 0 ? (
            <>
              <StatusSlot status="works" members={busy} />
              <span className="sr-only">{text.chats.working(names)}</span>
            </>
          ) : null}
        </p>
        <p className="truncate text-muted-foreground tabular-nums">{treeWords(tree)}</p>
      </div>
    </Row>
  );
}
