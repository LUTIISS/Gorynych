import { MessageSquare } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useMemo, useState } from "react";
import { Link } from "wouter";
import { Failure, Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useOverlay } from "@/lib/overlay";
import { useSlow } from "@/lib/use-slow";
import { Screen } from "@/shell/screen";
import { settingsAddress } from "@/settings/map";
import { useData } from "@/state/data";
import { setSettings, setting, useSetting } from "@/state/settings";
import { text } from "@/text";
import { DeedWindow, type Held, smallOnPhone } from "./deed-window";
import type { DeedId } from "./deeds";
import { Biscuit, BiscuitOutline, Dough } from "./flat";
import { lookUp, newOf, readHow, readNames, SEEN, type Shelves, shelvesOf, THINGS, TOLD, useKnown } from "./known";
import { useThing } from "./use-thing";
import { glued, tell, type Told } from "./words";

const words = text.chronicle;

/** What the person and the agents have done together, as gingerbreads on a shelf. A press takes one into the hand. */
export function ChronicleScreen() {
  const how = useSetting("chronicle", readHow);
  return (
    <Screen title={words.title} back="/settings" isDeep>
      {how === "off" ? (
        <Message
          title={words.isOff}
          action={
            <Button variant="primary" onClick={() => void setSettings({ chronicle: null })}>
              {words.on}
            </Button>
          }
        >
          {words.isOffText}
        </Message>
      ) : (
        <Shelf isOpen={how === "all"} />
      )}
    </Screen>
  );
}

function Shelf({ isOpen }: { isOpen: boolean }) {
  const known = useKnown();
  const isReady = useData((data) => data.ready);
  const isSlow = useSlow(!known.done && !known.problem);
  useEffect(() => void lookUp(), []);
  if (known.done && isReady) return <Filled isOpen={isOpen} shelves={shelvesOf(known)} />;
  if (known.problem) return <Failure title={words.failed} problem={known.problem} onRetry={() => void lookUp()} />;
  return (
    <p role="status" className="text-muted-foreground">
      {isSlow ? words.loading : null}
    </p>
  );
}

function Filled({ isOpen, shelves: { done, baking, riddle, boxes } }: { isOpen: boolean; shelves: Shelves }) {
  const overlay = useOverlay();
  const take = useThing();
  const { fresh, isFirst } = useFresh(done);
  const chats = useData((data) => data.chats);
  const toCome = isOpen ? [...baking.map(({ id }) => id), ...(riddle ? [riddle] : []), ...boxes] : [];

  const nameOf = (chatId: string) => chats.find(({ id, deletedAt }) => id === chatId && !deletedAt)?.title;
  const all: Held[] = [
    ...done.map((deed) => ({ id: deed.id, told: tell(deed.id, deed, nameOf(deed.chatId)) })),
    ...toCome.map((id) => ({ id, told: tell(id), isToCome: true })),
  ];
  const wanted = overlay.name === "deed" ? all.find(({ id }) => id === overlay.subject) : undefined;
  const placeOf = useCallback((id: DeedId) => document.querySelector<HTMLElement>(`[data-shelf] [data-biscuit="${id}"]`), []);
  const toChat = (id: DeedId) => {
    const chatId = done.find((deed) => deed.id === id)?.chatId;
    if (!chatId || nameOf(chatId) === undefined) return null;
    return (
      <Button asChild variant="ghost" className={smallOnPhone}>
        <Link href={`/chat/${chatId}`} title={words.openChat}>
          <MessageSquare />
          <span className="max-md:sr-only">{words.openChat}</span>
        </Link>
      </Button>
    );
  };

  return (
    <div className="relative flex flex-col gap-10">
      <BiscuitOutline />
      <div>
        <p className={cn("mb-6 text-balance md:mb-8", isFirst ? "" : "text-muted-foreground")}>
          {isFirst ? (
            <>
              <strong className="block text-title font-semibold">{words.before(done.length)}</strong>
              <span className="text-muted-foreground">{words.beforeText}</span>
            </>
          ) : done.length ? (
            words.lead
          ) : (
            words.none
          )}{" "}
          <Link href={settingsAddress("wardrobe")} className="rounded-sm text-foreground underline decoration-current/45 underline-offset-4 pointer-coarse:py-3.25">
            {words.reward.toWardrobe}
          </Link>
        </p>
        {all.length ? (
          <ul data-shelf className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:gap-x-7 lg:grid-cols-4 lg:gap-y-9">
            {all.map(({ id, told, isToCome = false }, place) => (
              <Card
                key={id}
                id={id}
                told={told}
                isFresh={fresh.has(id) && !isFirst}
                isToCome={isToCome}
                falls={isFirst ? place : undefined}
                onOpen={() => overlay.open("deed", id)}
              />
            ))}
          </ul>
        ) : null}
      </div>
      {!isOpen && (baking.length || riddle) ? (
        <Part title={words.oven} lead={words.ovenLead}>
          <ul className="grid gap-5 md:grid-cols-2 md:gap-7">
            {baking.map(({ id, have, of }) => (
              <InTheOven key={id} id={id} baked={have / of} name={words.deeds[id].title} about={words.commits(have, of)} />
            ))}
            {riddle ? <InTheOven id={riddle} baked={0.12} about={words.deeds[riddle].hint} /> : null}
          </ul>
        </Part>
      ) : null}
      {!isOpen && boxes.length ? (
        <Part title={words.boxes} lead={words.boxesLead}>
          <Boxes ids={boxes} />
        </Part>
      ) : null}
      <div className="border-t pt-4">
        <div className="-ms-3 flex flex-wrap gap-1">
          <Button variant="ghost" size="compact" onClick={() => void setSettings({ chronicle: isOpen ? null : "all" })}>
            {isOpen ? words.hideAll : words.showAll}
          </Button>
          <Button variant="ghost" size="compact" onClick={() => void setSettings({ chronicle: "off" })}>
            {words.off}
          </Button>
        </div>
      </div>
      <DeedWindow wanted={wanted} placeOf={placeOf} take={take} onClose={overlay.close} actions={toChat} />
    </div>
  );
}

/**
 * What was not here the last time. It stays marked for as long as the person is on the page, and counts as seen from the moment on in which the page has
 * shown it. The first time everything is new, so a word over all of them says it instead.
 */
function useFresh(done: Shelves["done"]): { fresh: ReadonlySet<string>; isFirst: boolean } {
  const [before] = useState(() => setting(SEEN, readNames));
  const fresh = useMemo(() => new Set(newOf(done, before).map(({ id }) => id)), [done, before]);
  useEffect(() => {
    if (!done.length) return;
    const names = done.map(({ id }) => id);
    const isKnown = (name: string) => newOf(done, setting(name, readNames)).length === 0;
    if (!isKnown(SEEN) || !isKnown(TOLD)) void setSettings({ [SEEN]: names, [TOLD]: [...names, THINGS] });
  }, [done]);
  return { fresh, isFirst: before === undefined && done.length > 1 };
}

interface CardProps {
  id: DeedId;
  told: Told;
  isFresh: boolean;
  isToCome: boolean;
  /** The first time they fall onto the table one after the other. */
  falls: number | undefined;
  onOpen(): void;
}

function Card({ id, told, isFresh, isToCome, falls, onOpen }: CardProps) {
  return (
    <li>
      <button type="button" onClick={onOpen} className="group/card flex w-full touch-manipulation flex-col items-center rounded-2xl text-center outline-offset-8">
        <span className={cn("relative block w-full max-w-53", falls !== undefined && "animate-fall")} style={falls === undefined ? undefined : { animationDelay: `${falls * 110}ms` }}>
          <Biscuit id={id} className={cn(isToCome && "opacity-45")} />
          {isFresh ? <span className="absolute end-0 top-0.5 rounded-full bg-primary px-2.5 py-0.5 text-small font-medium text-primary-foreground">{words.fresh}</span> : null}
        </span>
        <strong className="mt-3 block font-semibold text-balance md:mt-4 md:text-title">{glued(told.title)}</strong>
        <span className="mt-1 block text-small text-balance text-muted-foreground">{glued(told.line)}</span>
      </button>
    </li>
  );
}

function Part({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border-t pt-7">
      <div className="mb-5 gap-3 md:flex md:items-baseline">
        <h2 id={id} className="text-title font-semibold">
          {title}
        </h2>
        <p className="text-muted-foreground">{lead}</p>
      </div>
      {children}
    </section>
  );
}

/** Without a name it is a riddle, and what stands beside it says how to come to it. */
function InTheOven({ id, baked, name, about }: { id: DeedId; baked: number; name?: string; about: string }) {
  return (
    <li className="flex items-center gap-4">
      <Dough id={id} baked={baked} className="w-24 shrink-0 md:w-29" />
      <div className="min-w-0">
        <p className="font-semibold">
          {name ?? (
            <>
              <span aria-hidden="true">?</span>
              <span className="sr-only">{words.unnamed}</span>
            </>
          )}
        </p>
        <p className="text-small text-pretty text-muted-foreground">{about}</p>
      </div>
    </li>
  );
}

const TURNS = [-2, 1.5, -1, 2, -1.6];
const answers = Object.values(words.fromTheBox);
/** So long an answer is read. */
const ANSWERS = 1_800;

/**
 * Boxes that say what everybody does with such a box. Nobody comes to what is inside, but there is an answer. Whoever only listens misses nothing by it, and
 * nobody has to go through all of them with the keyboard.
 */
function Boxes({ ids }: { ids: DeedId[] }) {
  const [tried, setTried] = useState<{ id: DeedId; times: number }>();
  const [isHeard, setHeard] = useState(false);
  useEffect(() => {
    if (!tried) return;
    setHeard(true);
    const timer = setTimeout(setHeard, ANSWERS, false);
    return () => clearTimeout(timer);
  }, [tried]);
  return (
    <div aria-hidden="true" className="flex flex-wrap gap-3.5 md:gap-5">
      {ids.map((id, place) => {
        const isTried = isHeard && tried?.id === id;
        return (
          <button key={id} type="button" tabIndex={-1} onClick={() => setTried({ id, times: (tried?.times ?? 0) + 1 })} className="cursor-default outline-none select-none">
            <span key={isTried ? tried.times : 0} className={cn("block", isTried && "animate-rattle")}>
              <Box turn={TURNS[place % TURNS.length]!} says={isTried ? answers[Math.min(tried.times, answers.length) - 1]! : words.box} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Box({ turn, says }: { turn: number; says: string }) {
  return (
    <svg viewBox="0 0 128 98" className="w-26 overflow-visible md:w-32">
      <g transform={`rotate(${turn} 64 46)`}>
        <rect y="5" width="128" height="92" rx="3" className="fill-(--biscuit-shade)" />
        <rect width="128" height="92" rx="3" fill="#eadcc3" />
        <rect x="5" y="5" width="118" height="82" fill="none" stroke="#d9452a" strokeWidth="1.6" />
        <rect x="10" y="10" width="108" height="48" fill="#1c4b45" />
        <text x="64" y="48" textAnchor="middle" fill="#eadcc3" fontSize="38" fontWeight="800">
          ?
        </text>
        <text x="64" y="77" textAnchor="middle" fill="#1c4b45" fontSize="12.5" fontWeight="800" textLength="98" lengthAdjust="spacingAndGlyphs">
          {says}
        </text>
      </g>
    </svg>
  );
}
