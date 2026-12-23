import { Plus } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { Link } from "wouter";
import type { Chat } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { arrange } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { ChatRow, DenseChatRow } from "@/shell/chat-row";
import { useData } from "@/state/data";
import { text } from "@/text";

interface ChatListProps {
  chats: Chat[];
  now: number;
  /** For the sidebar, where a chat takes one line. */
  dense?: boolean;
}

/** First those that wait for the person, then the rest by project, the freshest at the top. */
export function ChatList({ chats, now, dense }: ChatListProps) {
  const projects = useData((data) => data.projects);
  const { needsMe, groups } = useMemo(() => arrange(chats, projects), [chats, projects]);
  const Row = dense ? DenseChatRow : ChatRow;

  return (
    <div data-chats className={cn("flex flex-col", dense ? "gap-2" : "gap-4")}>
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
          <ul>
            {needsMe.map((chat) => (
              <li key={chat.id}>
                <Row chat={chat} now={now} project={projects.find(({ id }) => id === chat.projectId)?.name} />
              </li>
            ))}
          </ul>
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
          <ul>
            {inProject.map((chat) => (
              <li key={chat.id}>
                <Row chat={chat} now={now} />
              </li>
            ))}
          </ul>
        </section>
      ))}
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
