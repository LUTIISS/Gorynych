import { CheckCheck } from "lucide-react";
import { type ReactNode, type Ref, useEffect, useId, useMemo, useRef } from "react";
import { useRoute } from "wouter";
import type { Away, Chat, Session } from "@/api/types";
import { Extra } from "@/components/broken";
import { GROUP_NAME } from "@/components/list-head";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { Tip } from "@/components/ui/tooltip";
import { arrange, CLOCK, type Group, inPlace, placeName, shownOf } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { ROOMY, useMedia } from "@/lib/hooks";
import { statusOf, strongest } from "@/lib/status";
import { isOvernight } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { useStill } from "@/lib/use-still";
import { useEveryProject } from "@/macs/everywhere";
import { agree, useIsOpen, useLinesOf, writeOf } from "@/overview/brief";
import { useWriterName } from "@/overview/use-writer";
import { LiveRows } from "@/sessions/live-rows";
import { ChatRow, DenseChatRow } from "@/shell/chat-row";
import { ClockRow, ProjectRow } from "@/shell/project-row";
import { useSortings } from "@/sorting/shelf";
import { SortingOffer } from "@/sorting/sorting-offer";
import { useApart } from "@/state/apart";
import { forgetAway, openNews, useNewsTime } from "@/state/away";
import { lookAtAll } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { reading } from "@/state/reading";
import { showAll, unfolded, useFolded, usePinned } from "@/state/sidebar";
import { useStore } from "@/state/store";
import { text } from "@/text";

interface ChatListProps {
  chats: Chat[];
  /** What is open in a terminal, and no chat yet. */
  terminal?: Session[];
  now: number;
  /** For the sidebar, where a chat takes one line and a project is there also without a chat. */
  dense?: boolean;
  /** Something was looked for, so everything that was found is seen: nothing folded, nothing left out. */
  found?: boolean;
  /** Over those who wait: how many there are. */
  waitingHead?: Ref<HTMLDivElement>;
}

const NONE: Session[] = [];

/**
 * First those that wait for the person, then what has ended while they were away, what they have pinned, what goes by the clock, and the
 * rest by project, the freshest at the top.
 */
export function ChatList({ chats, terminal = NONE, now, dense, found, waitingHead }: ChatListProps) {
  const projects = useEveryProject();
  const pinned = usePinned();
  const apart = useApart();
  const lastNews = useNewsTime();
  const news = found ? undefined : lastNews;
  const fresh = useMemo(
    () => arrange(chats, projects, pinned, terminal, news, apart),
    [chats, projects, pinned, terminal, news, apart],
  );
  const { still, held, hands } = useStill(fresh, inPlace);
  const { needsMe, meanwhile, kept, byClock, groups, elsewhere } = still;
  const Row = dense ? DenseChatRow : ChatRow;
  // Everything that is on the page comes first.
  const ready = useData((data) => data.ready);
  useSortings(useSlow(ready));

  return (
    <div data-chats {...hands} className={cn("flex flex-col", dense ? "gap-1.5" : "gap-3")}>
      {needsMe.length > 0 ? (
        <section>
          <div
            ref={waitingHead}
            className={cn("flex items-center justify-between gap-2 ps-7.5 pe-2", dense ? "min-h-row" : ["min-h-control", GROUP_NAME])}
          >
            <h2 className="min-w-0 truncate text-small font-medium text-warning">{text.nav.needsMe}</h2>
            <Pill tone="warning" className="px-2 tabular-nums" title={text.nav.needsMeCount(needsMe.length)}>
              {needsMe.length}
            </Pill>
          </div>
          <ul>
            {needsMe.map((chat) => (
              <li key={chat.id}>
                <Row chat={chat} now={now} project={placeName(chat, projects)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {news && meanwhile.length > 0 ? <Meanwhile chats={meanwhile} time={news} now={now} dense={dense} /> : null}
      {kept.length > 0 ? (
        <section>
          <GroupTitle dense={dense}>{text.chats.pinned}</GroupTitle>
          <ul>
            {kept.map((chat) => (
              <li key={chat.id}>
                <Row chat={chat} now={now} project={placeName(chat, projects)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {byClock.length > 0 ? <ByClock chats={byClock} now={now} dense={dense} found={found} /> : null}
      {groups
        // A project where nothing goes on is a line of the sidebar, but nothing that was looked for.
        .filter(({ chats, terminal }) => chats.length + terminal.length > 0 || (dense && !found))
        .map((group) => (
          <Project key={group.projectId} group={group} held={held} now={now} dense={dense} found={found} />
        ))}
      {elsewhere.length > 0 ? (
        <section>
          <GroupTitle dense={dense}>{text.sessions.elsewhere}</GroupTitle>
          <ul>
            <LiveRows sessions={elsewhere} now={now} dense={dense} all={found} />
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** Over chats that no project holds together. */
function GroupTitle({ dense, children }: { dense?: boolean; children: string }) {
  return (
    <h2
      className={cn(
        "flex items-center truncate ps-7.5 pe-2 text-small font-medium text-muted-foreground",
        dense ? "min-h-row" : ["min-h-control", GROUP_NAME],
      )}
    >
      {children}
    </h2>
  );
}

/** Where the clock speaks, the next one first. They come and go by themselves, so here they are out of the way of the others. */
function ByClock({ chats, now, dense, found }: Omit<ChatListProps, "terminal">) {
  const projects = useData((data) => data.projects);
  const list = useId();
  const folded = useFolded().includes(CLOCK) && !found;
  const [, open] = useRoute("/chat/:id");
  const inFront = useStore(reading, (id) => id);
  // Folded away, and yet one always sees where one is.
  const shown = folded ? chats.filter(({ id }) => dense && id === open?.id) : chats;
  const Row = dense ? DenseChatRow : ChatRow;
  return (
    <section>
      <div className={dense ? undefined : GROUP_NAME}>
        <ClockRow
          chats={chats}
          folded={folded}
          controls={list}
          status={strongest(chats.map((chat) => statusOf(chat, inFront)))}
          dense={dense}
        />
      </div>
      {shown.length > 0 ? (
        <ul id={list}>
          {shown.map((chat) => (
            <li key={chat.id}>
              <Row chat={chat} now={now} project={placeName(chat, projects)} byClock />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

interface MeanwhileProps extends Pick<ChatListProps, "chats" | "now" | "dense"> {
  time: Away;
}

/** What has ended while the person was away, each with a line about where it stands. It goes when it was looked at. */
function Meanwhile({ chats, time: { since, until }, now, dense }: MeanwhileProps) {
  const projects = useEveryProject();
  const heading = useId();
  const roomy = useMedia(ROOMY);
  const [, open] = useRoute("/chat/:id");
  const isAmongThem = chats.some(({ id }) => id === open?.id);
  useEffect(() => openNews(isAmongThem ? open?.id : undefined), [isAmongThem, open?.id]);
  useEffect(() => () => openNews(undefined), []);
  useLinesOf(chats);
  const Row = dense ? DenseChatRow : ChatRow;
  return (
    <section>
      <div className={cn("flex items-center justify-between gap-2 ps-7.5", dense ? "min-h-row pe-0.5" : ["min-h-control", GROUP_NAME])}>
        <h2 id={heading} className="min-w-0 truncate text-small font-medium">
          {isOvernight(since, Date.parse(until)) ? text.nav.overnight : text.nav.meanwhile}
        </h2>
        <Tip label={text.nav.readAll}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={text.nav.readAll}
            onClick={() => {
              // It goes at once, also from under the pointer. Whatever could not be told to the Mac comes back.
              forgetAway();
              void lookAtAll(chats);
            }}
            className={cn("[&_svg]:size-4", dense && "size-7 pointer-coarse:size-control")}
          >
            <CheckCheck />
          </Button>
        </Tip>
      </div>
      {/* Beside a sidebar it is asked there, and once is enough */}
      {dense || !roomy ? <OfferLines chats={chats} /> : null}
      <ul aria-labelledby={heading}>
        {chats.map((chat) => (
          <li key={chat.id}>
            <Row chat={chat} now={now} project={placeName(chat, projects)} isNews />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Asked once: whether the lightest model may write a line about each. It costs a little, and here is where it is wanted. Whoever says
 * no is not asked again.
 */
function OfferLines({ chats }: Pick<ChatListProps, "chats">) {
  const isOpen = useIsOpen();
  const name = useWriterName();
  if (!isOpen || !name) return null;
  const words = text.overview.chat;
  return (
    <div className="flex flex-col items-start gap-1.5 ps-7.5 pe-2 pb-2 text-small">
      <p className="text-soft-foreground">{words.offer(name)}</p>
      <div className="flex gap-1">
        <Button size="compact" onClick={() => void writeOf(chats)}>
          {words.write}
        </Button>
        <Button variant="ghost" size="compact" onClick={() => agree(false)}>
          {words.no}
        </Button>
      </div>
    </div>
  );
}

interface ProjectProps extends Omit<ChatListProps, "chats" | "terminal"> {
  group: Group;
  /** A pointer is over the list, and no row may come or go because of what a chat has to say. */
  held: boolean;
}

function Project({ group, held, now, dense, found }: ProjectProps) {
  const { projectId, project, chats, terminal } = group;
  const list = useId();
  const folded = useFolded().includes(projectId) && !found;
  const all = useStore(unfolded, (ids) => ids.has(projectId));
  const [, open] = useRoute("/chat/:id");
  const inFront = useStore(reading, (id) => id);
  const statuses = chats.map((chat) => statusOf(chat, inFront));
  const important = (chat: Chat) => chat.id === open?.id || statusOf(chat, inFront) !== "quiet";
  const wanted = shownOf(chats, important);
  const before = useRef({ chats, wanted });
  useEffect(() => {
    if (!held) before.current = { chats, wanted };
  });
  const isIn = (some: Chat[]) => (chat: Chat) => some.some(({ id }) => id === chat.id);
  const [wasSeen, wasThere] = [isIn(before.current.wanted), isIn(before.current.chats)];
  // One that was not there at all has just been moved here by the person.
  const short = held ? chats.filter((chat) => wasSeen(chat) || !wasThere(chat)) : wanted;
  const shown = all || found ? chats : short;
  const Row = dense ? DenseChatRow : ChatRow;
  const name = project?.name ?? text.chats.noProject;
  const here = dense ? chats.find(({ id }) => id === open?.id) : undefined;

  return (
    <section>
      <div className={dense ? undefined : GROUP_NAME}>
        <ProjectRow group={group} folded={folded} controls={list} status={strongest(statuses)} dense={dense} />
      </div>
      {folded && here ? (
        // Folded away, and yet one always sees where one is.
        <ul>
          <li>
            <Row chat={here} now={now} />
          </li>
        </ul>
      ) : null}
      {folded || found || !project ? null : (
        <Extra where="offer">
          <SortingOffer projectId={projectId} name={name} dense={dense} />
        </Extra>
      )}
      {folded || chats.length + terminal.length === 0 ? null : (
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
          <LiveRows sessions={terminal} now={now} dense={dense} project={project} all={found} />
        </ul>
      )}
    </section>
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
