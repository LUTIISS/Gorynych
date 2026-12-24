import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRoute } from "wouter";
import type { Chat } from "@/api/types";
import { Pill } from "@/components/ui/pill";
import { type Arranged, arrange, type Group, inPlace, shownOf } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { statusOf, strongest } from "@/lib/status";
import { ChatRow, DenseChatRow } from "@/shell/chat-row";
import { ProjectRow } from "@/shell/project-row";
import { useData } from "@/state/data";
import { reading } from "@/state/reading";
import { showAll, unfolded, useFolded, usePinned } from "@/state/sidebar";
import { useStore } from "@/state/store";
import { text } from "@/text";

interface ChatListProps {
  chats: Chat[];
  now: number;
  /** For the sidebar, where a chat takes one line and a project is there also without a chat. */
  dense?: boolean;
  /** Something was looked for, so everything that was found is seen: nothing folded, nothing left out. */
  found?: boolean;
}

/** First those that wait for the person, then the rest by project, the freshest at the top. */
export function ChatList({ chats, now, dense, found }: ChatListProps) {
  const projects = useData((data) => data.projects);
  const pinned = usePinned();
  const fresh = useMemo(() => arrange(chats, projects, pinned), [chats, projects, pinned]);
  const { arranged, held, hands } = useSteadyOrder(fresh);
  const { needsMe, groups } = arranged;
  const Row = dense ? DenseChatRow : ChatRow;

  return (
    <div data-chats {...hands} className={cn("flex flex-col", dense ? "gap-1.5" : "gap-3")}>
      {needsMe.length > 0 ? (
        <section>
          <div className={cn("flex items-center justify-between gap-2 ps-7.5 pe-2", dense ? "min-h-row" : "min-h-control")}>
            <h2 className="min-w-0 truncate text-small font-medium text-warning">{text.nav.needsMe}</h2>
            <Pill tone="warning" className="px-2 tabular-nums" title={text.nav.needsMeCount(needsMe.length)}>
              {needsMe.length}
            </Pill>
          </div>
          <ul>
            {needsMe.map((chat) => (
              <li key={chat.id}>
                <Row chat={chat} now={now} project={projects.find(({ id }) => id === chat.projectId)?.name} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {groups
        .filter(({ chats }) => dense || chats.length > 0)
        .filter(({ chats }) => !found || chats.length > 0)
        .map((group) => (
          <Project key={group.projectId} group={group} held={held} now={now} dense={dense} found={found} />
        ))}
    </div>
  );
}

interface ProjectProps extends Omit<ChatListProps, "chats"> {
  group: Group;
  /** A pointer is over the list, and no row may come or go because of what a chat has to say. */
  held: boolean;
}

function Project({ group, held, now, dense, found }: ProjectProps) {
  const { projectId, project, chats } = group;
  const list = useId();
  const folded = useFolded().includes(projectId) && !found;
  const all = useStore(unfolded, (ids) => ids.has(projectId));
  const [, open] = useRoute("/chat/:id");
  const inFront = useStore(reading, (id) => id);
  const statuses = chats.map((chat) => statusOf(chat, inFront));
  const important = (chat: Chat) => chat.id === open?.id || statusOf(chat, inFront) !== "quiet";
  const wanted = shownOf(chats, important);
  const before = useRef(wanted);
  useEffect(() => {
    if (!held) before.current = wanted;
  });
  const short = held ? chats.filter(({ id }) => before.current.some((chat) => chat.id === id)) : wanted;
  const shown = all || found ? chats : short;
  const Row = dense ? DenseChatRow : ChatRow;
  const name = project?.name ?? text.chats.noProject;

  return (
    <section>
      <ProjectRow group={group} folded={folded} controls={list} status={strongest(statuses)} dense={dense} />
      {folded || chats.length === 0 ? null : (
        <ul id={list}>
          {shown.map((chat) => (
            <li key={chat.id}>
              <Row chat={chat} now={now} />
            </li>
          ))}
          {short.length < chats.length && !found ? (
            <li>
              <button
                type="button"
                aria-label={all ? text.chats.showLessOf(name) : text.chats.showAllOf(chats.length, name)}
                onClick={() => showAll(projectId, !all)}
                className={cn(
                  "flex w-full items-center rounded-lg ps-7.5 pe-2 text-start text-small text-muted-foreground",
                  "transition-colors duration-150 hover:bg-hover hover:text-foreground",
                  dense ? "min-h-row" : "min-h-control",
                )}
              >
                {all ? text.chats.showLess : text.chats.showAll(chats.length)}
              </button>
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}

/** A pointer that has not moved for this long is not about to press anything. */
const REST = 4000;

/** While a mouse is at work in the list, every row stays under it. What has changed finds its place afterwards. */
function useSteadyOrder(fresh: Arranged) {
  const [held, setHeld] = useState(false);
  const before = useRef(fresh);
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!held) before.current = fresh;
  }, [held, fresh]);
  useEffect(() => () => clearTimeout(rest.current), []);

  const letGo = useCallback(() => {
    clearTimeout(rest.current);
    setHeld(false);
  }, []);
  const onPointerMove = useCallback(
    (event: React.PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      clearTimeout(rest.current);
      rest.current = setTimeout(letGo, REST);
      setHeld(true);
    },
    [letGo],
  );
  return {
    arranged: held ? inPlace(before.current, fresh) : fresh,
    held,
    hands: { onPointerMove, onPointerLeave: letGo },
  };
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
