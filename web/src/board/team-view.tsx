import { Check, ChevronDown, ExternalLink, SquareKanban } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { type ReactNode, useCallback, useMemo, useRef } from "react";
import type { TeamBoard, TeamCard as Card, TeamViewName } from "@/api/types";
import { Failure, Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { type MenuGroups, menuItem, menuPanel } from "@/components/ui/menu";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { ago } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { keepOff } from "@/lib/windows";
import { StandDot } from "@/project/stands";
import { Trouble } from "@/project/trouble";
import { chooseWhose, type Whose } from "@/project/whose";
import { useTaskHere } from "@/task/open";
import { text } from "@/text";
import { KeptScroll } from "./kept-scroll";
import { PhoneColumns } from "./phone-columns";
import { type Choice, type Lane, lanesOf, NONE, NOWHERE, type TeamFilters, titleOfCard } from "./team";
import { TeamCard } from "./team-card";
import { useCards } from "./use-cards";
import { type Held, tint } from "./use-hold";
import { nameOfLane, useMoveCard } from "./use-move-card";
import type { useTeam } from "./use-team";

interface TeamViewProps {
  team: ReturnType<typeof useTeam>;
  filters: TeamFilters;
  wide: boolean;
}

/** The board of the team as it is on GitHub: its columns with their names and colours, its cards in their order. */
export function TeamView({ team, filters, wide }: TeamViewProps) {
  const { mine, whose, choices, current, choose, views, shelf } = team;
  const now = useNow();
  const { value: said } = mine;
  if (said === undefined) {
    if (mine.problem) return <Failure title={text.team.failed} problem={mine.problem} onRetry={mine.again} className="p-4 md:p-6" />;
    return <Coming />;
  }
  if (said.lacks === "program" || said.lacks === "login") {
    return (
      <div className="p-4 md:p-6">
        <Message title={text.team.failed} />
        <Trouble said={said} className="mt-3 max-w-dialog" />
      </div>
    );
  }
  const { value: board, problem, again } = shelf;
  return (
    <>
      {/* A phone has no room for a name where there is nothing to choose */}
      {choices.length > 1 || views.length > 1 || (wide && current.id !== NONE) ? (
        <Boards choices={choices} current={current} onChoose={choose}>
          {views.length > 1 ? <Views views={views} current={team.view} onChoose={team.chooseView} /> : null}
        </Boards>
      ) : null}
      {said.lacks === "boards" ? <Line>{<Trouble said={said} />}</Line> : null}
      {board === undefined ? (
        problem ? <Failure title={text.team.failed} problem={problem} onRetry={again} className="p-4 md:p-6" /> : <Coming />
      ) : (
        <>
          {problem ? (
            <Line>
              <span role="status">{text.team.old(problem, ago(board.at, now))}</span>
            </Line>
          ) : null}
          {board.cards.length === 0 ? <Nothing whose={whose} /> : null}
          {/* Another board, or another person's cards, are read from the beginning */}
          <Columns key={`${board.id} ${board.view} ${whose}`} board={board} filters={filters} whose={whose} me={said.me} wide={wide} />
          {board.more > 0 ? <Line>{text.team.more(board.cards.length, board.more)}</Line> : null}
        </>
      )}
    </>
  );
}

/** A word above or below the columns, about all of them. */
const Line = ({ children }: { children: ReactNode }) => (
  <div className="shrink-0 px-4 pt-3 text-small text-soft-foreground md:px-6">{children}</div>
);

function Nothing({ whose }: { whose: Whose }) {
  return (
    <Line>
      <span className="inline-flex flex-wrap items-center gap-x-1 text-muted-foreground">
        {whose === "mine" ? text.team.noneOfMine : text.team.empty}
        {whose === "mine" ? (
          <Button variant="ghost" size="compact" onClick={() => chooseWhose("all")} className="px-2 font-normal">
            {text.tasks.showAll}
          </Button>
        ) : null}
      </span>
    </Line>
  );
}

/** Stands for columns that are on their way. */
function Coming() {
  const isSlow = useSlow(true);
  if (!isSlow) return null;
  return (
    <div role="status" aria-label={text.common.loading} className="flex min-h-0 flex-1 gap-2.5 overflow-hidden p-4 md:px-6">
      {Array.from({ length: 4 }, (_, place) => (
        <div key={place} className="flex w-72 shrink-0 flex-col gap-1.5 rounded-2xl bg-sunken p-1.5 pt-10">
          <div className="skeleton h-24 rounded-xl" />
          {place % 2 === 0 ? <div className="skeleton h-20 rounded-xl" /> : null}
        </div>
      ))}
    </div>
  );
}

interface BoardsProps {
  choices: Choice[];
  current: Choice;
  onChoose(id: string): void;
  /** After them, before the way to GitHub. */
  children: ReactNode;
}

/** Which board is looked at, with how much on each is the person's. */
function Boards({ choices, current, onChoose, children }: BoardsProps) {
  return (
    <div className="flex shrink-0 items-center gap-1 border-b px-3 py-0.5 md:px-5 md:py-1.5">
      <div role="group" aria-label={text.team.boards} className="no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto overscroll-x-contain">
        {choices.map(({ id, title, mine }) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === current.id}
            onClick={() => onChoose(id)}
            className={cn(
              "flex h-control shrink-0 items-center gap-1.5 rounded-lg px-3 text-small font-medium text-muted-foreground",
              "transition-colors duration-150 hover:text-foreground aria-pressed:bg-raised aria-pressed:text-foreground",
            )}
          >
            <span className="max-w-56 truncate">{title ?? text.team.none}</span>
            <span aria-hidden="true" className="font-normal tabular-nums">
              {mine}
            </span>
            <span className="sr-only">{text.team.onYou(mine)}</span>
          </button>
        ))}
      </div>
      {children}
      {current.url ? (
        <Tip label={text.team.open}>
          <Button asChild variant="ghost" size="icon">
            <a href={current.url} target="_blank" rel="noreferrer" aria-label={text.team.open}>
              <ExternalLink className="size-4!" />
            </a>
          </Button>
        </Tip>
      ) : null}
    </div>
  );
}

interface ViewsProps {
  views: TeamViewName[];
  current: string | undefined;
  onChoose(id: string): void;
}

/** The ways of the team to look at its board, by the names that they have there. */
function Views({ views, current, onChoose }: ViewsProps) {
  const name = views.find(({ id }) => id === current)?.name ?? "";
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" size="compact" aria-label={text.team.view(name)} title={text.team.view(name)} className="max-w-1/2 min-w-0 font-normal">
          <span className="truncate">{name}</span>
          <ChevronDown />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} collisionPadding={keepOff(8)} className={cn(menuPanel, "min-w-56")}>
          <DropdownMenu.RadioGroup value={current} onValueChange={onChoose}>
            {views.map((one) => (
              <DropdownMenu.RadioItem key={one.id} value={one.id} className={menuItem}>
                <span className="min-w-0 flex-1 wrap-anywhere">{one.name}</span>
                <Check aria-hidden="true" className={cn("text-primary-text", one.id !== current && "invisible")} />
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

interface ColumnsProps {
  board: TeamBoard;
  filters: TeamFilters;
  whose: Whose;
  me?: string;
  wide: boolean;
}

function Columns({ board, filters, whose, me, wide }: ColumnsProps) {
  const lanes = useMemo(() => lanesOf(board, filters), [board, filters]);
  const view = useRef<HTMLDivElement>(null);
  const now = useNow();
  const { move, question } = useMoveCard(board);
  const opened = useTaskHere();
  // Where no board says it, the place of a card follows from its task.
  const isFixed = board.id === NONE;
  const isMixed = new Set(board.cards.flatMap(({ task }) => task?.repository ?? [])).size > 1;

  const laneOf = (id: string) => lanes.find(({ cards }) => cards.some((card) => card.id === id));
  const cardAt = (id: string): Held<string> | undefined => {
    const from = laneOf(id)?.id;
    if (!from) return undefined;
    return { id, from, targets: isFixed ? [] : lanes.map((lane) => lane.id).filter((lane) => lane !== from) };
  };
  const { held, said, onPress, stopAt, group } = useCards<string>({
    view,
    columns: lanes.map(({ id }) => id),
    nameOf: (id) => nameOfLane(lanes.find((lane) => lane.id === id) ?? { id, cards: [] }),
    cardAt,
    titleAt: (id) => titleOfCard(board.cards.find((card) => card.id === id) ?? {}),
    staysPut: text.team.staysPut,
    drop({ id, from, targets, over }) {
      const card = board.cards.find((one) => one.id === id);
      const lane = lanes.find((one) => one.id === over);
      if (card && lane && lane.id !== from && targets.includes(lane.id)) move(card, lane);
    },
  });
  const moves = useCallback(
    (card: Card, column: string): MenuGroups[number] =>
      isFixed
        ? []
        : lanes
            .filter(({ id }) => id !== column)
            .map((lane) => ({ label: text.team.moveTo(nameOfLane(lane)), icon: SquareKanban, run: () => move(card, lane) })),
    [isFixed, lanes, move],
  );
  const stop = stopAt(lanes.find(({ cards }) => cards.length > 0)?.cards[0]?.id);

  const draw = (lane: Lane) => (
    <ul aria-label={nameOfLane(lane)} className="flex flex-col gap-1.5">
      {lane.cards.map((card) => (
        <TeamCard
          key={card.id}
          card={card}
          column={lane.id}
          board={board.url}
          now={now}
          isMixed={isMixed}
          isAmongAll={whose === "all"}
          me={me}
          isStop={stop === card.id}
          isOpen={opened !== undefined && opened === card.task?.url}
          isHeld={held?.id === card.id}
          onPress={onPress}
          moves={moves}
        />
      ))}
    </ul>
  );

  return (
    <div role="group" aria-label={board.title} aria-describedby="team-how" {...group} className="flex min-h-0 flex-1 flex-col">
      <p id="team-how" hidden>
        {text.board.how}
      </p>
      <p role="status" className="sr-only">
        {said}
      </p>
      {wide ? (
        <div ref={view} className="quiet-scrollbar min-h-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain">
          <div className="grid h-full auto-cols-[minmax(13rem,22rem)] grid-flow-col gap-2.5 p-4 md:px-6">
            {lanes.map((lane) => (
              <section
                key={lane.id}
                data-column={lane.id}
                aria-label={text.board.columnOf(nameOfLane(lane), lane.cards.length)}
                className={cn("flex min-h-0 min-w-0 flex-col rounded-2xl", tint(lane.id, held))}
              >
                <h2 aria-hidden="true" className="flex h-10 shrink-0 items-center gap-2 px-3 text-small font-medium">
                  {lane.id === NOWHERE ? null : <StandDot color={lane.color} />}
                  <span className="truncate">{nameOfLane(lane)}</span>
                  <span className="font-normal text-muted-foreground tabular-nums">{lane.cards.length}</span>
                </h2>
                <KeptScroll of={`${board.id} ${board.view} ${lane.id}`}>{draw(lane)}</KeptScroll>
              </section>
            ))}
          </div>
        </div>
      ) : (
        <PhoneColumns
          label={board.title}
          columns={lanes.map((lane) => ({
            id: lane.id,
            name: nameOfLane(lane),
            size: lane.cards.length,
            mark: lane.id === NOWHERE ? null : <StandDot color={lane.color} />,
          }))}
          usual={lanes.find(({ cards }) => cards.length > 0)?.id ?? lanes[0]?.id ?? NOWHERE}
        >
          {(id) => draw(lanes.find((lane) => lane.id === id)!)}
        </PhoneColumns>
      )}
      {question}
    </div>
  );
}
