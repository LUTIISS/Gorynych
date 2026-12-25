import { ArrowUpRight, CircleCheck, FolderInput, Undo2 } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useRef } from "react";
import { Link, useLocation } from "wouter";
import type { Chat, Reason, Sorting } from "@/api/types";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { type MenuGroups, MoreButton, WithContextMenu } from "@/components/ui/menu";
import { Pill } from "@/components/ui/pill";
import { Select } from "@/components/ui/select";
import { Tick } from "@/components/ui/tick";
import { placeOf } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { shortPath } from "@/lib/path";
import { shortAgo } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { chatAddress, projectAddress } from "@/lib/windows";
import { Mark } from "@/overview/row";
import { chip, chipToPress } from "@/project/part";
import { ProjectScreen } from "@/project/project-screen";
import { useChatMenu } from "@/shell/chat-row";
import { Screen } from "@/shell/screen";
import { ask, atWork, titleOf } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { text } from "@/text";
import { type Card, type Choices, give, goalsOf, type Pile, tick } from "./plan";
import { useGoing } from "./moving";
import { choose, type Done, moveAll, takeAllBack, useDone, usePlan, useSortings } from "./shelf";

/** Chats of a folder full of different things, each under the one that it is really about. One press, and all of them are there. */
export function SortingScreen({ id }: { id: string }) {
  const project = useData((data) => data.projects.find((one) => one.id === id));
  const hasChats = useData((data) => data.chats.some((chat) => chat.projectId === id && placeOf(chat) === "chats"));
  const { all, problem, again } = useSortings();
  const done = useDone(id);
  const isSlow = useSlow(all === undefined && problem === undefined);
  // It has the words for a project that is not there, or not yet.
  if (!project) return <ProjectScreen id={id} />;
  const sorting = all?.find((one) => one.projectId === id);
  const words = text.sorting;
  return (
    <Screen title={words.title} below={project.name} back={projectAddress(id)} isDeep>
      {done ? <Result done={done} /> : null}
      {sorting ? (
        <Whole sorting={sorting} isOver={done !== null} />
      ) : all ? (
        done ? null : <p className="text-soft-foreground">{hasChats ? words.one : words.noChats}</p>
      ) : problem !== undefined ? (
        <Failure title={words.unread} problem={problem} onRetry={again} />
      ) : isSlow ? (
        <SkeletonRows count={6} className="rounded-xl" />
      ) : null}
    </Screen>
  );
}

function Whole({ sorting, isOver }: { sorting: Sorting; isOver: boolean }) {
  const { projectId } = sorting;
  const plan = usePlan(sorting);
  const { piles, stays, moves } = plan;
  const going = useGoing();
  const now = useNow();
  const words = text.sorting;
  const change = (next: (now: Choices) => Choices) => choose(projectId, next);
  const places = sorting.places.map(({ path, name }) => ({ value: path, label: name, hint: shortPath(path) }));
  return (
    <>
      {piles.length > 0 ? (
        <div className="flex max-w-read flex-col gap-2 text-soft-foreground">
          <p>{words.lead}</p>
          <p>{words.safe}</p>
        </div>
      ) : isOver ? null : (
        <div className="max-w-read">
          <h2 className="text-title font-semibold">{words.none}</h2>
          {stays.length > 0 ? <p className="mt-1 text-soft-foreground">{words.noneText}</p> : null}
        </div>
      )}
      {piles.map((pile) => (
        <PileView key={pile.path} pile={pile} now={now} onTick={(ids, goes) => change((now) => tick(now, ids, goes))} />
      ))}
      {stays.length > 0 ? (
        <Group title={words.stays(stays.length)} about={piles.length > 0 ? words.staysAbout : undefined} isQuiet>
          {stays.map(({ chat, among }) => (
            <StayRow key={chat.id} chat={chat} among={among} now={now} places={places} onGive={(path) => change((now) => give(now, chat.id, path))} />
          ))}
        </Group>
      ) : null}
      {piles.length > 0 ? (
        <div className="sticky bottom-3 z-1 mt-6 flex items-center gap-3 rounded-xl border bg-card p-2 shadow-soft">
          <Button variant="primary" disabled={moves.length === 0 || going !== null} onClick={() => void moveAll(projectId, plan)} className="tabular-nums max-sm:w-full">
            {going ? words.going(going.at, going.of) : moves.length === 0 ? words.nobody : words.go(moves.length, goalsOf(moves))}
          </Button>
        </div>
      ) : null}
    </>
  );
}

interface GroupProps {
  title: string;
  about?: string;
  /** In front of the title: a tick for all of them. */
  mark?: ReactNode;
  /** Beside the title. */
  beside?: ReactNode;
  isQuiet?: boolean;
  children: ReactNode;
}

function Group({ title, about, mark, beside, isQuiet, children }: GroupProps) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="mt-6">
      <div className="flex min-w-0 gap-2.5 pb-1">
        {mark ? <span className="flex h-(--text-base--line-height) items-center">{mark}</span> : null}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 id={heading} title={title} className={cn("min-w-0 truncate font-semibold", isQuiet && "text-soft-foreground")}>
              {title}
            </h2>
            {beside}
          </div>
          {about ? <p className={cn("text-small text-muted-foreground", isQuiet ? "max-w-read" : "truncate")}>{about}</p> : null}
        </div>
      </div>
      <ul aria-labelledby={heading}>{children}</ul>
    </section>
  );
}

interface PileViewProps {
  pile: Pile;
  now: number;
  onTick(ids: string[], goes: boolean): void;
}

/** A folder, and everything that belongs there. */
function PileView({ pile: { path, name, projectId, cards }, now, onTick }: PileViewProps) {
  const words = text.sorting;
  const ticked = cards.filter(({ goes }) => goes).length;
  const all = cards.map(({ chat }) => chat.id);
  return (
    <Group
      title={name}
      about={`${text.projects.chats(cards.length)}, ${shortPath(path)}`}
      mark={<Tick on={ticked === cards.length || (ticked > 0 && "mixed")} label={words.all(name)} onChange={(goes) => onTick(all, goes)} />}
      beside={projectId === undefined ? <Pill className="px-2 py-0 font-normal">{words.fresh}</Pill> : null}
    >
      {cards.map((card) => (
        <CardRow key={card.chat.id} card={card} now={now} onTick={(goes) => onTick([card.chat.id], goes)} />
      ))}
    </Group>
  );
}

/** Why it belongs there, in a few words. */
function reasonOf(reason: Reason | undefined): string {
  const words = text.sorting;
  if (!reason) return words.given;
  const { written, read, folder } = reason;
  const why = written > 0 ? words.written(written) : read > 0 ? words.read(read) : words.named;
  return folder === undefined ? why : `${why}, ${words.inCopy(folder.split("/").at(-1) ?? folder)}`;
}

/** Pressed anywhere it is ticked, or the tick goes. */
function CardRow({ card: { chat, reason, goes }, now, onTick }: { card: Card; now: number; onTick(goes: boolean): void }) {
  const [, navigate] = useLocation();
  const own = useChatMenu(chat);
  const words = text.sorting;
  const menu = useMemo<MenuGroups>(
    () => [[{ label: words.openChat, icon: ArrowUpRight, run: () => navigate(chatAddress(chat.id)) }], ...own],
    [words, navigate, chat.id, own],
  );
  return (
    <WithContextMenu groups={menu}>
      <li className={line}>
        <label className="flex min-w-0 flex-1 cursor-pointer gap-2.5 py-2 ps-2">
          <Mark>
            <Tick on={goes} label={titleOf(chat)} onChange={onTick} />
          </Mark>
          <Words chat={chat} now={now} isQuiet={!goes}>
            {goes && atWork(chat).length > 0 ? words.answers : reasonOf(reason)}
          </Words>
        </label>
        <MoreButton label={text.actions.label(titleOf(chat))} groups={menu} className="size-7 pointer-coarse:size-control" />
      </li>
    </WithContextMenu>
  );
}

const line = cn(
  "-mx-2 flex min-w-0 items-center gap-1 rounded-lg pe-1 transition-colors duration-150",
  "hover:bg-hover has-[[data-state=open]]:bg-hover data-[state=open]:bg-hover",
);

/** What it is called, when something last happened there, and a line below. */
function Words({ chat, now, isQuiet, link, children }: { chat: Chat; now: number; isQuiet?: boolean; link?: boolean; children: string }) {
  const title = titleOf(chat);
  return (
    <span className="min-w-0 flex-1 text-small">
      <span className="flex min-w-0 items-baseline gap-2">
        {link ? (
          <Link href={chatAddress(chat.id)} title={title} className="-my-3.25 truncate rounded-sm py-3.25 hover:underline">
            {title}
          </Link>
        ) : (
          <span title={title} className={cn("truncate", isQuiet && "text-muted-foreground")}>
            {title}
          </span>
        )}
        <time dateTime={chat.updatedAt} className="ms-auto shrink-0 text-label text-muted-foreground tabular-nums">
          {shortAgo(chat.updatedAt, now)}
        </time>
      </span>
      <span className="block truncate text-muted-foreground">{children}</span>
    </span>
  );
}

interface StayRowProps {
  chat: Chat;
  among: string[];
  now: number;
  places: { value: string; label: string; hint: string }[];
  onGive(path: string): void;
}

/** Nobody can tell where it belongs, and maybe the person can. */
function StayRow({ chat, among, now, places, onGive }: StayRowProps) {
  const words = text.sorting;
  const why = among.length > 1 ? words.several(among.join(", ")) : among[0] !== undefined ? words.touches(among[0]) : words.unknown;
  return (
    <WithContextMenu groups={useChatMenu(chat)}>
      <li className={cn(line, "gap-3 py-2 ps-2")}>
        <Words chat={chat} now={now} link>
          {why}
        </Words>
        <Select
          label={words.where(titleOf(chat))}
          value={undefined}
          placeholder={words.here}
          options={places}
          onChange={onGive}
          action={{ label: words.other, icon: FolderInput, run: () => ask({ kind: "move", chats: [chat] }) }}
          className="w-40 shrink-0 max-sm:w-32"
        />
      </li>
    </WithContextMenu>
  );
}

/** What has come of it, and the way back for all of it at once. */
function Result({ done }: { done: Done }) {
  const chats = useData((data) => data.chats);
  const projects = useData((data) => data.projects);
  const going = useGoing();
  const heading = useRef<HTMLHeadingElement>(null);
  // The button that was pressed is gone, and here is what it has done.
  useEffect(() => heading.current?.focus(), []);
  const words = text.sorting;
  const of = new Map(chats.map((chat) => [chat.id, chat]));
  const isHere = ({ projectId }: Chat) => projectId === done.projectId;
  const moved = [...done.back, ...done.unsure].flatMap(({ chatId }) => of.get(chatId) ?? []).filter((chat) => !isHere(chat));
  const waiting = done.waits.flatMap((id) => of.get(id) ?? []).filter(isHere).length;
  const goals = projects
    .map(({ id, name }) => ({ id, name, count: moved.filter(({ projectId }) => projectId === id).length }))
    .filter(({ count }) => count > 0)
    .toSorted((one, other) => other.count - one.count);
  return (
    <section aria-labelledby="sorted" className="mb-6 flex flex-col items-start gap-3 rounded-xl border bg-card p-4">
      <h2 id="sorted" ref={heading} tabIndex={-1} className="flex items-center gap-2 font-semibold tabular-nums outline-none">
        {moved.length > 0 ? <CircleCheck aria-hidden="true" className="size-4.5 shrink-0 text-success" /> : null}
        {words.done(moved.length)}
      </h2>
      {goals.length > 0 ? (
        <ul className="flex min-w-0 flex-wrap gap-1.5">
          {goals.map(({ id, name, count }) => (
            <li key={id} className="flex min-w-0">
              <Link href={`/chats?project=${encodeURIComponent(id)}`} className={chipToPress}>
                <span className={cn(chip, "tabular-nums")}>{words.goal(name, count)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {waiting > 0 ? <p className="text-small text-soft-foreground">{words.waits(waiting)}</p> : null}
      {done.stayed.map(({ chatId, problem }) => {
        const chat = of.get(chatId);
        return chat ? (
          <p key={chatId} className="text-small text-soft-foreground">
            {words.stayed(titleOf(chat), problem)}
          </p>
        ) : null;
      })}
      {moved.length + waiting > 0 ? (
        <Button disabled={going !== null} onClick={() => void takeAllBack(done)}>
          <Undo2 />
          {going ? words.going(going.at, going.of) : words.back}
        </Button>
      ) : null}
    </section>
  );
}
