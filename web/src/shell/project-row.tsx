import {
  ChevronRight,
  FolderInput,
  FolderOpen,
  FolderSearch,
  FoldVertical,
  FolderX,
  MessageSquarePlus,
  NotebookText,
  Pin,
  PinOff,
  Plus,
  SquareTerminal,
} from "lucide-react";
import { type DragEvent, type ReactNode, useMemo, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import type { Project, Session } from "@/api/types";
import { AllButton } from "@/choosing/choosing-bar";
import { areIn, press, useChoosing } from "@/choosing/state";
import { StatusSlot } from "@/components/chat-status";
import { Button } from "@/components/ui/button";
import { type MenuGroups, MoreButton, WithContextMenu } from "@/components/ui/menu";
import { type Group, headsOf, placeOf } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { useOverlay } from "@/lib/overlay";
import type { Status } from "@/lib/status";
import { inApp, projectAddress, sessionsAddress, sortingAddress } from "@/lib/windows";
import { reveal } from "@/project/actions";
import { TerminalSign } from "@/sessions/terminal-sign";
import { useOffer } from "@/sorting/shelf";
import { ask } from "@/state/chat-actions";
import { data } from "@/state/data";
import { fold, foldOthers, pin, showAll } from "@/state/sidebar";
import { text } from "@/text";
import { droppedChats, holdsChats } from "@/tree/drag";

const newChatIn = (projectId: string) => `/new?project=${encodeURIComponent(projectId)}`;

/** What can be done with a project, wherever its name stands over its chats. */
function useProjectMenu(project: Project | undefined, pinned: boolean): MenuGroups {
  const [, navigate] = useLocation();
  const { open } = useOverlay();
  const { isShelf } = useOffer(project?.id);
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
        { label: words.page, icon: FolderOpen, run: () => navigate(projectAddress(project.id)) },
        { label: text.sessions.title, icon: SquareTerminal, run: () => navigate(sessionsAddress({ projectId: project.id })) },
        { label: text.context.connectLong, icon: NotebookText, run: () => open("folders", project.id) },
        // Only where different things lie in one folder.
        ...(isShelf ? [{ label: text.sorting.title, icon: FolderInput, run: () => navigate(sortingAddress(project.id)) }] : []),
        pinned
          ? { label: words.unpin, icon: PinOff, run: () => pin(project.id, false) }
          : { label: words.pin, icon: Pin, run: () => pin(project.id, true) },
        ...(inApp() ? [{ label: words.reveal, icon: FolderSearch, run: () => void reveal(project.id) }] : []),
        { label: words.foldOthers, icon: FoldVertical, run: () => foldOthers(project.id, everybody()) },
      ],
      [{ label: words.removeFromList, icon: FolderX, run: () => ask({ kind: "project", project }) }],
    ];
  }, [project, pinned, isShelf, navigate, open]);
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
 * The name of a project over its chats. It leads to the page of the project, as it does everywhere, and the arrow before it
 * folds the chats away. Then the row speaks for them: how many there are, and whether one of them has something for the person.
 */
export function ProjectRow({ group, folded, controls, status, dense }: ProjectRowProps) {
  const { project, projectId, pinned, chats, terminal } = group;
  const menu = useProjectMenu(project, pinned);
  const [, open] = useRoute("/project/:id");
  const isOpen = open?.id === projectId;
  const name = project?.name ?? text.chats.noProject;
  const row = (
    <>
      <span className="min-w-0 truncate" title={project ? text.projects.pageOf(name) : name}>
        {name}
      </span>
      {pinned ? (
        <>
          <Pin aria-hidden="true" className="size-3 shrink-0" />
          <span className="sr-only">{text.projects.pinned}</span>
        </>
      ) : null}
      {folded ? <Inside group={group} status={status} /> : null}
    </>
  );
  const nameStyle = cn(
    "flex min-w-0 flex-1 items-center gap-2 rounded-lg pe-2 text-small font-medium text-muted-foreground",
    "transition-colors duration-150 group-hover/project:text-foreground",
    dense ? "min-h-row" : "min-h-control",
  );
  const { isOver, ...dropping } = useDrop(project);
  const where = dense ? "sidebar" : "page";
  const choosing = useChoosing(where);
  const own = chats.map(({ id }) => id);
  const chooseAll = () => {
    press(where, own);
    // Nobody is chosen without being seen.
    fold(projectId, false);
    showAll(projectId, true);
  };
  return (
    <WithContextMenu groups={menu}>
      <div
        {...dropping}
        className={cn(
          "group/project relative flex min-w-0 items-stretch rounded-lg transition-colors duration-150",
          isOpen ? "bg-selected" : "hover:bg-hover has-[button[data-state=open]]:bg-hover",
          isOver && "bg-hover outline-2 -outline-offset-2 outline-ring",
        )}
      >
        {chats.length + terminal.length > 0 ? (
          <button
            type="button"
            aria-label={text.projects.chatsIn(name)}
            aria-expanded={!folded}
            aria-controls={folded ? undefined : controls}
            onClick={() => fold(projectId, !folded)}
            className={cn(
              "group/arrow relative flex w-7.5 shrink-0 items-center rounded-lg ps-1 text-muted-foreground hover:text-foreground",
              // A finger has more of it than is seen: up to the edge of the screen, and into the gap before the name.
              "pointer-coarse:after:absolute pointer-coarse:after:inset-y-0 pointer-coarse:after:-start-1.5 pointer-coarse:after:-end-1",
            )}
          >
            <span className="rounded-md p-1 transition-colors duration-150 group-hover/arrow:bg-selected">
              <ChevronRight className={cn("size-3.5 transition-transform duration-150", !folded && "rotate-90")} />
            </span>
          </button>
        ) : (
          <span className="w-7.5 shrink-0" />
        )}
        <h2 className="flex min-w-0 flex-1">
          {project ? (
            <Link
              href={projectAddress(projectId)}
              aria-current={isOpen ? "page" : undefined}
              draggable={false}
              className={cn(nameStyle, isOpen && "text-foreground")}
            >
              {row}
            </Link>
          ) : (
            // It has left the list, and there is no page of it.
            <span className={nameStyle}>{row}</span>
          )}
        </h2>
        {choosing ? (
          chats.length > 0 ? (
            <AllButton
              label={text.choosing.allOf(name)}
              isOn={areIn(choosing.ids, own)}
              onPress={chooseAll}
              className={cn(dense && "h-7 pointer-coarse:h-control")}
            />
          ) : null
        ) : project ? (
          <Side>
            <Button asChild variant="ghost" size="icon" className={cn("[&_svg]:size-4", dense && "size-7 pointer-coarse:hidden")}>
              <Link href={newChatIn(projectId)} aria-label={text.nav.newChatIn(name)} title={text.nav.newChatIn(name)}>
                <Plus />
              </Link>
            </Button>
            <MoreButton
              label={text.projects.actions(name)}
              groups={menu}
              className={cn(dense && "size-7 pointer-coarse:size-control")}
            />
          </Side>
        ) : null}
      </div>
    </WithContextMenu>
  );
}

/** Chats that are dropped on the name of a project move there, after a question. */
function useDrop(project: Project | undefined) {
  const [isOver, setOver] = useState(false);
  if (!project) return { isOver: false };
  return {
    isOver,
    onDragOver(event: DragEvent) {
      if (!holdsChats(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setOver(true);
    },
    onDragLeave(event: DragEvent) {
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false);
    },
    onDrop(event: DragEvent) {
      setOver(false);
      const ids = droppedChats(event);
      if (ids.length === 0) return;
      event.preventDefault();
      const chats = data.get().chats.filter(({ id, projectId }) => ids.includes(id) && projectId !== project.id);
      if (chats.length > 0) ask({ kind: "move", chats, to: { projectId: project.id } });
    },
  };
}

/** What the chats of a project have to say while they are folded away. Its place is taken by the buttons that come with the mouse. */
function Inside({ group: { project, chats, terminal }, status }: Pick<ProjectRowProps, "group" | "status">) {
  return (
    <span
      className={cn(
        "ms-auto flex shrink-0 items-center gap-1.5",
        project && "transition-opacity duration-150 group-hover/project:opacity-0 group-has-[:focus-visible]/project:opacity-0",
        "pointer-coarse:opacity-100",
      )}
    >
      <InTerminal sessions={terminal} />
      {status === "quiet" ? null : (
        <>
          <StatusSlot status={status} members={chats.flatMap((chat) => headsOf(chat).members)} />
          <span className="sr-only">{text.status.inside[status]}</span>
        </>
      )}
      {chats.length > 0 ? (
        <>
          <span aria-hidden="true" className="text-label font-normal tabular-nums">
            {chats.length}
          </span>
          <span className="sr-only">{text.projects.chats(chats.length)}</span>
        </>
      ) : null}
    </span>
  );
}

/** What is open in a terminal, while it is folded away. One that is at work speaks for all. */
function InTerminal({ sessions }: { sessions: Session[] }) {
  const loudest = sessions.find(({ live }) => live === "working") ?? sessions[0];
  if (!loudest) return null;
  return (
    <>
      <TerminalSign of={loudest} />
      <span aria-hidden="true" className="text-label font-normal tabular-nums">
        {sessions.length}
      </span>
      <span className="sr-only">{text.sessions.count(sessions.length)}</span>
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
