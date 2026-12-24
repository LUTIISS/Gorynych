import { ChevronRight, FolderSearch, FoldVertical, FolderX, MessageSquarePlus, Pin, PinOff, Plus } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { Link, useLocation } from "wouter";
import { revealProject } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Project } from "@/api/types";
import { StatusSlot } from "@/components/chat-status";
import { Button } from "@/components/ui/button";
import { type MenuGroups, MoreButton, WithContextMenu } from "@/components/ui/menu";
import { type Group, placeOf } from "@/lib/chats";
import { cn } from "@/lib/cn";
import type { Status } from "@/lib/status";
import { inApp } from "@/lib/windows";
import { ask } from "@/state/chat-actions";
import { data } from "@/state/data";
import { showNotice } from "@/state/notice";
import { fold, foldOthers, pin } from "@/state/sidebar";
import { text } from "@/text";

const newChatIn = (projectId: string) => `/new?project=${encodeURIComponent(projectId)}`;

async function reveal(project: Project) {
  try {
    await revealProject(project.id);
  } catch (error) {
    showNotice(text.actions.failed(problemText(error)));
  }
}

/** What can be done with a project, wherever its name stands over its chats. */
function useProjectMenu(project: Project | undefined, pinned: boolean): MenuGroups {
  const [, navigate] = useLocation();
  return useMemo(() => {
    if (!project) return [];
    const words = text.projects;
    // Also a project that has left the list, while its chats are still here.
    const everybody = () => {
      const { projects, chats } = data.get();
      const used = chats.filter((chat) => placeOf(chat) === "chats").map(({ projectId }) => projectId);
      return [...new Set([...projects.map(({ id }) => id), ...used])];
    };
    return [
      [
        { label: text.nav.newChat, icon: MessageSquarePlus, run: () => navigate(newChatIn(project.id)) },
        pinned
          ? { label: words.unpin, icon: PinOff, run: () => pin(project.id, false) }
          : { label: words.pin, icon: Pin, run: () => pin(project.id, true) },
        ...(inApp() ? [{ label: words.reveal, icon: FolderSearch, run: () => void reveal(project) }] : []),
        { label: words.foldOthers, icon: FoldVertical, run: () => foldOthers(project.id, everybody()) },
      ],
      [{ label: words.removeFromList, icon: FolderX, run: () => ask({ kind: "project", project }) }],
    ];
  }, [project, pinned, navigate]);
}

interface ProjectRowProps {
  group: Group;
  folded: boolean;
  /** The id of the list of its chats. */
  controls: string;
  /** The strongest of what its chats have to say, for when they are folded away. */
  status: Status;
  /** For the sidebar, where every line counts. */
  dense?: boolean;
}

/**
 * The name of a project over its chats. The whole of it folds them away, and then the row speaks for them: how many
 * there are, and whether one of them has something for the person.
 */
export function ProjectRow({ group, folded, controls, status, dense }: ProjectRowProps) {
  const { project, projectId, pinned, chats } = group;
  const menu = useProjectMenu(project, pinned);
  const name = project?.name ?? text.chats.noProject;
  const quiet = "transition-opacity duration-150 group-hover/project:opacity-0 group-has-[:focus-visible]/project:opacity-0";
  return (
    <WithContextMenu groups={menu}>
      <div className="group/project relative flex min-w-0 items-center rounded-lg transition-colors duration-150 hover:bg-hover has-[button[data-state=open]]:bg-hover">
        <h2 className="flex min-w-0 flex-1">
          {chats.length > 0 ? (
            <button
              type="button"
              aria-expanded={!folded}
              aria-controls={folded ? undefined : controls}
              onClick={() => fold(projectId, !folded)}
              className={rowStyle(dense)}
            >
              <span className="flex size-3.5 shrink-0 items-center justify-center">
                <ChevronRight className={cn("size-3.5 transition-transform duration-150", !folded && "rotate-90")} />
              </span>
              <Name pinned={pinned}>{name}</Name>
              {folded ? (
                <span className={cn("ms-auto flex shrink-0 items-center gap-1.5 pointer-coarse:opacity-100", project && quiet)}>
                  {status === "quiet" ? null : (
                    <>
                      <StatusSlot status={status} members={chats.flatMap(({ members }) => members.filter(({ state }) => state === "working"))} />
                      <span className="sr-only">{text.status.inside[status]}</span>
                    </>
                  )}
                  <span aria-hidden="true" className="text-label font-normal tabular-nums">
                    {chats.length}
                  </span>
                  <span className="sr-only">{text.projects.chats(chats.length)}</span>
                </span>
              ) : null}
            </button>
          ) : (
            <Link href={newChatIn(projectId)} title={text.nav.newChatIn(name)} className={rowStyle(dense)}>
              <span className="size-3.5 shrink-0" />
              <Name pinned={pinned}>{name}</Name>
            </Link>
          )}
        </h2>
        {project ? (
          <Side>
            <Button asChild variant="ghost" size="icon" className={cn("[&_svg]:size-4", dense && "size-7 pointer-coarse:hidden")}>
              <Link href={newChatIn(projectId)} aria-label={text.nav.newChatIn(name)} title={text.nav.newChatIn(name)}>
                <Plus />
              </Link>
            </Button>
            <MoreButton label={text.projects.actions(name)} groups={menu} className={cn(dense && "size-7 pointer-coarse:size-control")} />
          </Side>
        ) : null}
      </div>
    </WithContextMenu>
  );
}

const rowStyle = (dense: boolean | undefined) =>
  cn(
    "flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-start text-small font-medium text-muted-foreground",
    "transition-colors duration-150 group-hover/project:text-foreground",
    dense ? "min-h-row" : "min-h-control",
  );

function Name({ pinned, children }: { pinned: boolean; children: string }) {
  return (
    <>
      <span className="min-w-0 truncate" title={children}>
        {children}
      </span>
      {pinned ? (
        <>
          <Pin aria-hidden="true" className="size-3 shrink-0" />
          <span className="sr-only">{text.projects.pinned}</span>
        </>
      ) : null}
    </>
  );
}

/** Comes with the mouse and with the focus, and stays while its menu is open. A finger always sees it. */
function Side({ children }: { children: ReactNode }) {
  return (
    <span
      className={cn(
        "absolute inset-y-0 end-0.5 flex items-center opacity-0 transition-opacity duration-150",
        "group-hover/project:opacity-100 group-has-[:focus-visible]/project:opacity-100 has-[[data-state=open]]:opacity-100",
        "pointer-coarse:static pointer-coarse:opacity-100",
      )}
    >
      {children}
    </span>
  );
}
