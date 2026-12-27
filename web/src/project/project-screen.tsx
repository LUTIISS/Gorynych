import { Fence, FolderSearch, FolderX, MessageSquarePlus, MessagesSquare, NotebookText, Pin, PinOff, SquareTerminal } from "lucide-react";
import { useMemo } from "react";
import { Link, useLocation } from "wouter";
import type { Project } from "@/api/types";
import { chainOfProject, subjectOf } from "@/bounds/bounds";
import { Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { type MenuGroups, MoreButton } from "@/components/ui/menu";
import { ContextPart } from "@/context/context-part";
import { HistoryPart } from "@/history/history-part";
import { placeOf } from "@/lib/chats";
import { useOverlay } from "@/lib/overlay";
import { shortPath } from "@/lib/path";
import { inApp, sessionsAddress } from "@/lib/windows";
import { ArrangeMenu } from "@/overview/arrange-menu";
import type { BlockId } from "@/overview/arrangement";
import { PlaceContext } from "@/overview/context";
import { make, useDigest } from "@/overview/digest";
import { Made, Renew } from "@/overview/head";
import { Overview } from "@/overview/overview";
import { useSayInNewChat } from "@/overview/say";
import { reveal } from "@/project/actions";
import { useBeginChat } from "@/project/begin-chat";
import { Part } from "@/project/part";
import { TasksPart } from "@/project/tasks-part";
import { TreesPart } from "@/project/trees-part";
import { Screen } from "@/shell/screen";
import { ask } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { pin, usePinned } from "@/state/sidebar";
import { text } from "@/text";

const column = { gutter: "px-4 md:px-8", width: "max-w-pair" };

const chatsOf = (projectId: string) => `/chats?project=${encodeURIComponent(projectId)}`;

/** A project from above: what happens in it, and everything that belongs to it. */
export function ProjectScreen({ id }: { id: string }) {
  const project = useData((data) => data.projects.find((one) => one.id === id));
  const ready = useData((data) => data.ready);
  if (project) return <Whole key={project.id} project={project} />;
  return (
    <Screen title={ready ? text.projects.missing : ""} back="/projects">
      {ready ? (
        <Message
          title={text.projects.missing}
          action={
            <Button asChild>
              <Link href="/projects">{text.projects.toProjects}</Link>
            </Button>
          }
        >
          {text.projects.missingText}
        </Message>
      ) : (
        <SkeletonRows count={4} className="h-32 rounded-xl" />
      )}
    </Screen>
  );
}

/** The rest of the blocks has parts of their own here. */
const told: readonly BlockId[] = ["lately", "plan", "next", "remember"];

function Whole({ project }: { project: Project }) {
  const say = useSayInNewChat(project.id);
  const begin = useBeginChat();
  const place = useMemo(() => ({ project, say }), [project, say]);
  const { digest } = useDigest(project.id);
  const chats = useData((data) => data.chats.filter((chat) => chat.projectId === project.id && placeOf(chat) === "chats").length);
  const words = text.projects;
  return (
    <Screen
      title={project.name}
      below={shortPath(project.path)}
      back="/projects"
      column={column}
      actions={
        <div className="flex shrink-0 items-center gap-1 md:-me-3">
          {chats > 0 ? (
            <Button asChild variant="ghost" size="compact" className="font-normal text-muted-foreground tabular-nums max-sm:hidden">
              <Link href={chatsOf(project.id)} aria-label={words.chatsOf(chats, project.name)}>
                {words.chats(chats)}
              </Link>
            </Button>
          ) : null}
          <Button variant="primary" onClick={() => begin({ projectId: project.id })} className="max-sm:w-control max-sm:px-0">
            <MessageSquarePlus />
            <span className="max-sm:sr-only">{text.nav.newChat}</span>
          </Button>
          <ProjectMenu project={project} chats={chats} />
        </div>
      }
    >
      <PlaceContext value={place}>
        <div className="@container">
          <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(20rem,5fr)_minmax(0,7fr)] @5xl:gap-5">
            <Part
              title={text.overview.title}
              below={<Made sheet={digest} />}
              side={
                <>
                  <Renew sheet={digest} onRenew={() => void make(project.id)} />
                  <ArrangeMenu />
                </>
              }
            >
              <Overview project={project} say={say} only={told} />
            </Part>
            <div className="flex min-w-0 flex-col gap-4 @5xl:gap-5">
              <TasksPart />
              <TreesPart />
              <HistoryPart />
              <ContextPart />
            </div>
          </div>
        </div>
      </PlaceContext>
    </Screen>
  );
}

function ProjectMenu({ project, chats }: { project: Project; chats: number }) {
  const isPinned = usePinned().includes(project.id);
  const [, navigate] = useLocation();
  const overlay = useOverlay();
  const words = text.projects;
  const groups: MenuGroups = [
    [
      // On a phone there is no room for it in the header.
      ...(chats > 0 ? [{ label: words.chats(chats), icon: MessagesSquare, run: () => navigate(chatsOf(project.id)) }] : []),
      { label: text.sessions.title, icon: SquareTerminal, run: () => navigate(sessionsAddress({ projectId: project.id })) },
      { label: text.context.connectLong, icon: NotebookText, run: () => overlay.open("folders", project.id) },
      { label: text.bounds.title, icon: Fence, run: () => overlay.open("bounds", subjectOf(chainOfProject(project.id))) },
      isPinned
        ? { label: words.unpin, icon: PinOff, run: () => pin(project.id, false) }
        : { label: words.pin, icon: Pin, run: () => pin(project.id, true) },
      ...(inApp() ? [{ label: words.reveal, icon: FolderSearch, run: () => void reveal(project.id) }] : []),
    ],
    [{ label: words.removeFromList, icon: FolderX, run: () => ask({ kind: "project", project }) }],
  ];
  return <MoreButton label={words.actions(project.name)} groups={groups} />;
}
