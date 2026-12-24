import { Plus } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "wouter";
import type { Chat, Task } from "@/api/types";
import { FilterBar, FilterButton, FilterChips, type FilterGroup, pickAccount, pickProject } from "@/components/filters";
import { Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import type { MenuGroups } from "@/components/ui/menu";
import { SearchField } from "@/components/ui/search-field";
import { useAddress, useWords } from "@/lib/address";
import { lately } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { SPACIOUS, useMedia, useNow, WIDE } from "@/lib/hooks";
import { projectAddress } from "@/lib/windows";
import { useBeginChat } from "@/project/begin-chat";
import { takeWords } from "@/project/task-line";
import { ScreenHeader } from "@/shell/screen";
import { titleOf } from "@/state/chat-actions";
import { data, useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { text } from "@/text";
import { AboutTasks, pickTasks } from "./about-tasks";
import { ChatCard, TaskCard, taskId } from "./card";
import {
  type BoardFilters,
  canMove,
  type Cards,
  cardsOf,
  type Column,
  columns,
  sizeOf,
  type Stage,
} from "./columns";
import { KeptScroll } from "./kept-scroll";
import { actionsFor, byKeys, focusCard, neighbourOf } from "./keys";
import { moveTo } from "./move";
import { PhoneColumns } from "./phone-columns";
import { type BoardTasks, useBoardTasks } from "./use-board-tasks";
import { type Held, useHold } from "./use-hold";

/** All chats by what goes on in them. */
export function BoardScreen() {
  const ready = useData((data) => data.ready);
  const wide = useMedia(WIDE);
  const spacious = useMedia(SPACIOUS);
  const { get, set } = useAddress();
  const keepWords = useCallback((q: string) => set({ q }), [set]);
  const [words, setWords] = useWords(get("q") ?? "", keepWords);
  const projectId = get("project");
  const accountId = get("account");
  const filters = useMemo<BoardFilters>(() => ({ words, projectId, accountId }), [words, projectId, accountId]);
  const byProject = wide && get("by") === "project";
  const projects = useData((data) => data.projects);
  const accounts = useData((data) => data.accounts);
  const chats = useData((data) => data.chats);
  const tasks = useBoardTasks(projects, chats, projectId);
  const isEmpty = chats.length === 0 && tasks.cards.length === 0;
  const groups: FilterGroup[] = [
    {
      label: text.board.show,
      // A phone shows one column at a time, and no rows in it.
      options: wide
        ? [{ id: "by", label: text.board.byProject, on: byProject, press: () => set({ by: byProject ? undefined : "project" }) }]
        : [],
    },
    pickTasks(tasks),
    pickAccount(accounts, accountId, (account) => set({ account })),
    pickProject(lately(projects, chats), projectId, (project) => set({ project })),
  ];
  const field = { find: text.board.find, words, onWords: setWords };
  const hasChips = groups.some(({ options }) => options.some(({ chip }) => chip)) || words.trim() !== "";
  return (
    <>
      <ScreenHeader
        title={text.board.title}
        column={{ gutter: "px-4 md:px-6", width: "max-w-none" }}
        actions={
          spacious ? (
            // It ends the line. What is chosen comes before it, so that the field and the funnel stay where they are.
            <div role="search" aria-label={text.chats.filters} className="flex max-w-5/6 min-w-0 items-center gap-1.5">
              <FilterChips groups={groups} field={field} className="me-1.5 justify-end" />
              <SearchField label={field.find} value={words} onChange={setWords} className="w-60 shrink-0" />
              <FilterButton groups={groups} />
            </div>
          ) : wide ? null : (
            <FilterButton groups={groups} field={field} className="-me-2" />
          )
        }
      />
      {spacious || !(wide || hasChips) ? null : (
        // What is chosen has room around it already, for the finger.
        <div className={cn("shrink-0 border-b px-4 md:px-6", wide ? "py-2.5" : "py-0.5")}>
          {wide ? <FilterBar groups={groups} field={field} /> : <FilterChips groups={groups} field={field} withWords />}
        </div>
      )}
      {!ready ? (
        <div className="p-4 md:px-6">
          <SkeletonRows count={4} className="h-24 rounded-xl" />
        </div>
      ) : isEmpty ? (
        <div className="p-4 md:px-6 md:pt-6">
          <Message
            title={text.board.empty}
            action={
              <Button asChild variant="primary">
                <Link href="/new">
                  <Plus />
                  {text.nav.newChat}
                </Link>
              </Button>
            }
          >
            {text.board.emptyText}
          </Message>
        </div>
      ) : (
        <Board filters={filters} tasks={tasks} byProject={byProject} wide={wide} />
      )}
    </>
  );
}

interface BoardProps {
  filters: BoardFilters;
  tasks: BoardTasks;
  byProject: boolean;
  wide: boolean;
}

const stages: readonly Stage[] = ["queue", "done"];

function Board({ filters, tasks, byProject, wide }: BoardProps) {
  const chats = useData((data) => data.chats);
  const projects = useData((data) => data.projects);
  const cards = useMemo(() => cardsOf(chats, tasks.cards, filters), [chats, tasks.cards, filters]);
  const now = useNow();
  const begin = useBeginChat();
  const view = useRef<HTMLDivElement>(null);
  const [stop, setStop] = useState<string>();
  /** What is said to those who listen. */
  const [said, setSaid] = useState("");
  const nameOf = (id: string) => projects.find((project) => project.id === id)?.name ?? text.chats.noProject;

  const cardAt = (id: string): Held | undefined => {
    if (cards.tasks.some((task) => taskId(task) === id)) return { id, from: "queue", targets: ["work"] };
    const from = columns.find((column) => cards.chats[column].some((chat) => chat.id === id));
    const chat = from && cards.chats[from].find((one) => one.id === id);
    if (!chat) return undefined;
    return { id, from, targets: canMove(chat) ? stages.filter((stage) => stage !== from) : [] };
  };
  const titleAt = (id: string) => {
    const chat = data.get().chats.find((one) => one.id === id);
    return chat ? titleOf(chat) : (cards.tasks.find((task) => taskId(task) === id)?.title ?? "");
  };
  const drop = ({ id, from, targets, over }: Held) => {
    if (over === undefined || over === from) return;
    const task = cards.tasks.find((one) => taskId(one) === id);
    if (task) {
      if (over === "work") begin({ projectId: task.projectId, words: takeWords(task), folder: task.trees[0] });
      return;
    }
    const chat = cards.chats[from].find((one) => one.id === id);
    if (!chat) return;
    if (targets.includes(over)) void moveTo(chat, over as Stage);
    else showNotice(canMove(chat) ? text.board.onlyTwo : text.board.standsByItself);
  };
  const { held, setHeld, press } = useHold({ view, drop });

  // The same function for every card and for good, so that a card that has not changed is not drawn again.
  const latest = useRef({ cardAt, press });
  useLayoutEffect(() => {
    latest.current = { cardAt, press };
  });
  const onPress = useCallback((event: PointerEvent<HTMLElement>, id: string) => {
    const card = latest.current.cardAt(id);
    if (card) latest.current.press(event, card);
  }, []);
  const moves = useCallback((chat: Chat, column: Column): MenuGroups[number] => actionsFor(chat, column), []);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const link = event.target as HTMLElement;
    const id = link.closest<HTMLElement>("[data-card]")?.dataset.card;
    if (!id || !link.matches("[data-go]") || event.metaKey || event.ctrlKey || event.altKey) return;
    if (held) {
      const step = byKeys(event.key, held);
      if (!step) return;
      event.preventDefault();
      if (step.kind === "over") {
        setHeld({ ...held, over: step.column });
        setSaid(text.board.over(text.board.columns[step.column]));
      } else {
        setHeld(undefined);
        const column = held.over;
        const isMoved = step.kind === "put" && column !== undefined && column !== held.from;
        setSaid(isMoved ? text.board.put(titleAt(id), text.board.columns[column]) : text.board.back);
        if (isMoved) drop(held);
        focusCard(view, id);
      }
      return;
    }
    if (event.key === " ") {
      const card = cardAt(id);
      event.preventDefault();
      if (!card) return;
      if (card.targets.length === 0) return showNotice(text.board.standsByItself);
      setHeld({ ...card, over: card.from });
      setSaid(text.board.taken(titleAt(id)));
      return;
    }
    const next = neighbourOf(link, event.key);
    if (!next) return;
    event.preventDefault();
    next.focus();
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const isKnown = (id: string | undefined) => id !== undefined && cardAt(id) !== undefined;
  const first = columns.flatMap((column) => cards.chats[column].map(({ id }) => id))[0];
  const stopAt = isKnown(stop) ? stop : (first ?? (cards.tasks[0] && taskId(cards.tasks[0])));

  const draw = (of: Cards, column: Column, most: number, isMixed: boolean): ReactNode => (
    <CardList
      column={column}
      chats={of.chats[column]}
      tasks={column === "queue" ? of.tasks : NO_TASKS}
      most={most}
      nameOf={isMixed ? nameOf : undefined}
      about={tasks.about}
      isAmongAll={tasks.whose === "all"}
      me={tasks.said?.me}
      now={now}
      stop={stopAt}
      held={held?.id}
      onPress={onPress}
      moves={moves}
      // In rows it stands once, under all of them.
      foot={column === "queue" && !byProject ? <AboutTasks tasks={tasks} /> : null}
    />
  );
  const isMixed = !filters.projectId;
  const ids = lately(projects, chats).map(({ id }) => id);
  const lost = [...new Set(chats.map((chat) => chat.projectId))].filter((id) => !ids.includes(id));
  // Tasks from a repository that no project here is a copy of.
  const elsewhere = [...new Set(cards.tasks.filter(({ projectId }) => !projectId).map(({ repository }) => repository))];

  return (
    <div
      role="group"
      aria-label={text.board.title}
      aria-describedby="board-how"
      onKeyDown={onKeyDown}
      onFocus={(event) => setStop((event.target as HTMLElement).closest<HTMLElement>("[data-card]")?.dataset.card ?? stop)}
      onBlur={(event) => {
        if (held && !event.currentTarget.contains(event.relatedTarget) && document.hasFocus()) setHeld(undefined);
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <p id="board-how" hidden>
        {text.board.how}
      </p>
      <p role="status" className="sr-only">
        {said}
      </p>
      {!wide ? (
        <PhoneColumns cards={cards}>{(column) => draw(cards, column, ALL, isMixed)}</PhoneColumns>
      ) : byProject ? (
        <Rows view={view} held={held} cards={cards}>
          {[...ids, ...lost]
            .map((id) => ({ id, of: cardsOf(chats, tasks.cards, { ...filters, projectId: id }) }))
            .filter(({ id, of }) => (!filters.projectId || id === filters.projectId) && countOf(of) > 0)
            .map(({ id, of }) => (
              <section key={id} aria-label={nameOf(id)}>
                <h2 className="sticky start-0 w-fit px-1 pt-4 pb-1.5 text-small font-medium">
                  {projects.some((project) => project.id === id) ? (
                    <Link
                      href={projectAddress(id)}
                      title={text.projects.pageOf(nameOf(id))}
                      className="inline-flex items-center rounded-sm hover:underline pointer-coarse:min-h-control pointer-coarse:min-w-control"
                    >
                      {nameOf(id)}
                    </Link>
                  ) : (
                    nameOf(id)
                  )}
                </h2>
                <div className={grid}>
                  {columns.map((column) => (
                    <div key={column} data-column={column} className={cn("min-w-0 rounded-xl p-1.5", tint(column, held))}>
                      {draw(of, column, FEW, false)}
                    </div>
                  ))}
                </div>
              </section>
            ))}
          {elsewhere.map((repository) => (
            <section key={repository} aria-label={repository}>
              <h2 className="sticky start-0 w-fit px-1 pt-4 pb-1.5 text-small font-medium">{repository}</h2>
              <div className={grid}>
                <div data-column="queue" className={cn("min-w-0 rounded-xl p-1.5", tint("queue", held))}>
                  {draw({ ...cards, tasks: cards.tasks.filter((task) => isIn(task, repository)), chats: NO_CHATS }, "queue", FEW, false)}
                </div>
              </div>
            </section>
          ))}
          <AboutTasks tasks={tasks} />
        </Rows>
      ) : (
        <div ref={view} className="quiet-scrollbar min-h-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain">
          <div className={cn(grid, "h-full p-4 md:px-6")}>
            {columns.map((column) => (
              <section
                key={column}
                data-column={column}
                aria-label={text.board.columnOf(text.board.columns[column], sizeOf(cards, column))}
                className={cn("flex min-h-0 min-w-0 flex-col rounded-2xl", tint(column, held))}
              >
                <ColumnName column={column} size={sizeOf(cards, column)} />
                <KeptScroll of={column}>{draw(cards, column, ALL, isMixed)}</KeptScroll>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const isIn = (task: Task, repository: string) => !task.projectId && task.repository === repository;

const NO_TASKS: Task[] = [];
const NO_CHATS: Cards["chats"] = { queue: [], work: [], needs: [], review: [], done: [] };
const ALL = Number.POSITIVE_INFINITY;
/** In a row of a project, before the rest is asked for. */
const FEW = 4;

const grid = "grid grid-cols-[repeat(5,minmax(13rem,1fr))] gap-2.5";

const countOf = (cards: Cards) => columns.reduce((sum, column) => sum + sizeOf(cards, column), 0);

/** While a card is in the hand, the places for it are seen, and the one under it most of all. */
function tint(column: Column, held: Held | undefined): string {
  if (!held || !held.targets.includes(column)) return "bg-sunken";
  const isUnder = held.over === column;
  return cn("outline-2 -outline-offset-2 outline-dashed", isUnder ? "bg-primary-tint outline-ring" : "bg-sunken outline-input");
}

function ColumnName({ column, size }: { column: Column; size: number }) {
  const needs = column === "needs" && size > 0;
  return (
    <h2 aria-hidden="true" className="flex h-10 shrink-0 items-center gap-2 px-3 text-small font-medium">
      <span className={cn("truncate", needs && "text-warning")}>{text.board.columns[column]}</span>
      <span className={cn("font-normal tabular-nums", needs ? "text-warning" : "text-muted-foreground")}>{size}</span>
    </h2>
  );
}

interface RowsProps {
  view: RefObject<HTMLDivElement | null>;
  held: Held | undefined;
  cards: Cards;
  children: ReactNode;
}

/** A row for every project. Here all of them scroll together, under the names of the columns. */
function Rows({ view, held, cards, children }: RowsProps) {
  return (
    <div ref={view} className="quiet-scrollbar min-h-0 flex-1 overflow-auto overscroll-contain">
      {/* As wide as the narrowest columns together, so that the names above them reach as far as they do */}
      <div className="w-full min-w-min px-4 pb-8 md:px-6">
        <div className={cn(grid, "sticky top-0 z-10 bg-background py-2")}>
          {columns.map((column) => (
            <div key={column} className={cn("rounded-xl", tint(column, held))}>
              <ColumnName column={column} size={sizeOf(cards, column)} />
            </div>
          ))}
        </div>
        {children}
      </div>
    </div>
  );
}

interface CardListProps {
  column: Column;
  chats: Chat[];
  tasks: Task[];
  /** So many are drawn before the rest is asked for. */
  most: number;
  /** The names of projects, where cards of several stand together. */
  nameOf?: (projectId: string) => string;
  /** The tasks that a chat is about, by chat. */
  about: Map<string, Task[]>;
  /** The tasks of everybody are here. */
  isAmongAll: boolean;
  me: string | undefined;
  now: number;
  stop: string | undefined;
  held: string | undefined;
  onPress(event: PointerEvent<HTMLElement>, id: string): void;
  moves(chat: Chat, column: Column): MenuGroups[number];
  /** Under the last card. */
  foot: ReactNode;
}

function CardList(props: CardListProps) {
  const { column, chats, tasks, most, nameOf, about, isAmongAll, me, now, stop, held, onPress, moves, foot } = props;
  const [showsAll, setShowsAll] = useState(false);
  const size = chats.length + tasks.length;
  const isShort = !showsAll && size > most + 1;
  const some = isShort ? chats.slice(0, most) : chats;
  const others = isShort ? tasks.slice(0, Math.max(0, most - chats.length)) : tasks;
  if (size === 0) {
    return nameOf || most === ALL ? (
      <>
        <p className="px-1.5 py-1 text-small text-muted-foreground">{text.board.none[column]}</p>
        {foot}
      </>
    ) : null;
  }
  return (
    <>
      <ul aria-label={text.board.columns[column]} className="flex flex-col gap-1.5">
        {some.map((chat) => (
          <ChatCard
            key={chat.id}
            chat={chat}
            column={column}
            now={now}
            project={nameOf?.(chat.projectId)}
            about={about.get(chat.id)}
            isStop={stop === chat.id}
            isHeld={held === chat.id}
            onPress={onPress}
            moves={moves}
          />
        ))}
        {others.map((task) => {
          const id = taskId(task);
          return (
            <TaskCard
              key={id}
              task={task}
              column={column}
              now={now}
              project={task.projectId && nameOf?.(task.projectId)}
              isAmongAll={isAmongAll}
              me={me}
              isStop={stop === id}
              isHeld={held === id}
              onPress={onPress}
            />
          );
        })}
      </ul>
      {size > most + 1 ? (
        <Button
          variant="ghost"
          size="compact"
          aria-expanded={showsAll}
          onClick={() => setShowsAll(!showsAll)}
          className="mt-1 w-full font-normal text-muted-foreground"
        >
          {showsAll ? text.overview.less : text.board.more(size - most)}
        </Button>
      ) : null}
      {foot}
    </>
  );
}
