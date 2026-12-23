import { ChevronRight, Plus } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Link, useRoute } from "wouter";
import type { Chat } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { arrange, waiting, working } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { shortName } from "@/lib/names";
import { shortAgo } from "@/lib/time";
import { useData } from "@/state/data";
import { text } from "@/text";

interface ChatListProps {
  now: number;
  /** In the sidebar a chat takes one line, on a page of its own there is room for who is in it. */
  dense?: boolean;
}

export function ChatList({ now, dense }: ChatListProps) {
  const chats = useData((data) => data.chats);
  const projects = useData((data) => data.projects);
  const { needsMe, groups, archived } = useMemo(() => arrange(chats, projects), [chats, projects]);
  const [archiveOpen, setArchiveOpen] = useState(false);

  const row = (chat: Chat, withProject = false) => (
    <li key={chat.id}>
      <ChatRow
        chat={chat}
        now={now}
        dense={dense}
        project={withProject ? projects.find(({ id }) => id === chat.projectId)?.name : undefined}
      />
    </li>
  );

  return (
    <div className={cn("flex flex-col", dense ? "gap-2" : "gap-4")}>
      {needsMe.length > 0 ? (
        <section>
          <SectionLabel
            side={
              <Pill tone="primary" className="tabular-nums" title={text.nav.needsMeCount(needsMe.length)}>
                {needsMe.length}
              </Pill>
            }
          >
            {text.nav.needsMe}
          </SectionLabel>
          <ul>{needsMe.map((chat) => row(chat, true))}</ul>
        </section>
      ) : null}
      {groups.map(({ projectId, project, chats: inProject }) => (
        <section key={projectId}>
          <SectionLabel
            side={
              project ? (
                <Button asChild variant="ghost" size="icon" className="flush-end [&_svg]:size-4">
                  <Link href={`/new?project=${encodeURIComponent(projectId)}`} aria-label={text.nav.newChatIn(project.name)}>
                    <Plus />
                  </Link>
                </Button>
              ) : null
            }
          >
            {project?.name ?? text.chats.noProject}
          </SectionLabel>
          <ul>{inProject.map((chat) => row(chat))}</ul>
        </section>
      ))}
      {archived.length > 0 ? (
        <section>
          <button
            type="button"
            aria-expanded={archiveOpen}
            onClick={() => setArchiveOpen(!archiveOpen)}
            className="flex h-control w-full items-center gap-1.5 rounded-md px-2.5 text-label font-medium tracking-label text-muted-foreground uppercase hover:text-foreground"
          >
            {text.nav.archive}
            <span className="tabular-nums">{archived.length}</span>
            <ChevronRight className={cn("size-3.5 transition-transform duration-150", archiveOpen && "rotate-90")} />
          </button>
          {archiveOpen ? <ul>{archived.map((chat) => row(chat, true))}</ul> : null}
        </section>
      ) : null}
    </div>
  );
}

/** Small capitals over a group, as in the old tool. */
export function SectionLabel({ children, side }: { children: ReactNode; side?: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-2 px-2.5">
      <h2 className="min-w-0 truncate text-label font-medium tracking-label text-muted-foreground uppercase">
        {children}
      </h2>
      {side}
    </div>
  );
}

interface ChatRowProps {
  chat: Chat;
  now: number;
  dense?: boolean;
  project?: string;
}

function ChatRow({ chat, now, dense, project }: ChatRowProps) {
  const href = `/chat/${chat.id}`;
  const [active] = useRoute(href);
  const names = (list: Chat["members"]) => list.map((member) => shortName(member, chat.members));
  const asking = waiting(chat);
  const busy = working(chat);
  const state =
    asking.length > 0
      ? text.chats.waiting(names(asking))
      : busy.length > 0
        ? text.chats.working(names(busy))
        : chat.members.length > 0
          ? text.common.names(names(chat.members))
          : text.chats.nobody;
  const oneLine = dense && asking.length === 0;

  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-w-0 items-center gap-2.5 rounded-lg px-2.5 transition-colors duration-150",
        "hover:bg-hover aria-[current=page]:bg-selected",
        oneLine ? "min-h-control" : "py-2",
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className={cn(
            "truncate",
            dense ? "text-small" : "font-medium",
            dense && !active && asking.length === 0 && "text-soft-foreground",
            asking.length > 0 && "font-medium",
          )}
        >
          {chat.title || text.chats.untitled}
        </span>
        <span className={cn("flex min-w-0 gap-2 text-small text-muted-foreground", oneLine && "sr-only")}>
          <span className={cn("truncate", asking.length > 0 && "text-primary-text")}>{state}</span>
          {project ? <span className={cn("shrink-0", dense && "sr-only")}>{project}</span> : null}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1.5">
        {dense ? null : (
          <time dateTime={chat.updatedAt} className="text-small text-muted-foreground tabular-nums">
            {shortAgo(chat.updatedAt, now)}
          </time>
        )}
        <span className="flex items-center gap-1">
          {/* The marks turn, and this stays visible for those who have asked for less motion */}
          {busy.length > 0 ? <span className="me-0.5 size-1.5 rounded-full bg-info" /> : null}
          {chat.members.map((member) => (
            <ProviderMark key={member.id} provider={member.provider} busy={busy.includes(member)} className="size-3.5" />
          ))}
        </span>
      </span>
    </Link>
  );
}
