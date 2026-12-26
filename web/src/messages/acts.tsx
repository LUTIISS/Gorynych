import {
  ArrowUp,
  Copy,
  FileClock,
  ListEnd,
  MessagesSquare,
  PencilLine,
  RemoveFormatting,
  RotateCw,
  Split,
} from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";
import { answerMessage, takeWay } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat, Versions } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { marks } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { type MenuAction, MenuItems, MoreButton } from "@/components/ui/menu";
import { Tip } from "@/components/ui/tooltip";
import { copyBoth } from "@/lib/clipboard";
import { cn } from "@/lib/cn";
import { copyWithWord } from "@/lib/copy";
import { newKey } from "@/lib/key";
import { useOverlay } from "@/lib/overlay";
import { isElsewhere } from "@/macs/mark";
import { data } from "@/state/data";
import { showNotice } from "@/state/notice";
import type { Outgoing } from "@/state/outbox";
import { discard } from "@/state/send";
import { unlessNo, useSetting } from "@/state/settings";
import { useLiving, useLivingStore } from "@/thread/living";
import { usePeople } from "@/thread/people";
import type { Lane, Round } from "@/thread/rounds";
import { text } from "@/text";
import { asideOf, hasDeedsAfter, hasWritten } from "./aside";
import { useBranch } from "./branches";
import { toNextField } from "./change-form";
import { beginChange, sendOnceMore } from "./changing";
import { isAnswered, outcomeOf, saidIn, wholeRound } from "./copies";
import { useWay } from "./looking";
import { useOthers } from "./others";
import { Ways } from "./ways";
import { bare, formatted } from "./written";

/** Around everything that was said, and what can be done with it. */
export const saidGroup = "group/said";

/** It comes with the mouse and with the focus. A finger has nothing to hover with, so there it always stays. */
const shy = cn(
  "opacity-0 transition-opacity duration-150 pointer-coarse:opacity-100 has-[[data-state=open]]:opacity-100",
  "group-hover/said:opacity-100 group-has-[:focus-visible]/said:opacity-100",
);

/** What stands in its place gives way, and is back afterwards. */
const yields = cn(
  "transition-opacity duration-150 pointer-fine:group-hover/said:opacity-0",
  "pointer-fine:group-has-[:focus-visible]/said:opacity-0 pointer-fine:group-has-[button[data-state=open]]/said:opacity-0",
);

/** Its own size has the last word otherwise: `cn` does not know that both are one. */
const small = "size-7! pointer-coarse:size-control! [&_svg]:size-4";

/** The question with every answer to it. Only when there is one. */
function copyOfRound(round: Round, name: (memberId: string) => string): MenuAction[] {
  if (!isAnswered(round)) return [];
  const label = text.said.round(round.lanes.filter(saidIn).length);
  return [{ label, icon: MessagesSquare, run: () => void copyWithWord(wholeRound(round, name)) }];
}

/** Nothing is said into a chat that lies in the trash, or that has nobody in it. One goes back in a chat on the Mac where it lives. */
const useCanSay = () => {
  const { chat } = usePeople();
  return !chat.deletedAt && chat.members.length > 0 && !isElsewhere(chat.id);
};

/**
 * What stood below is out of sight now, and that may not be what was meant. `answer`: whose answer to which message has another
 * version. Otherwise it is the last message of the person.
 */
function tellOfRest(chatId: string, answer?: { seq: number; memberId: string }) {
  const takeBack = () => {
    const { chats, history, outbox } = data.get();
    // It has not even gone out.
    const isHere = ({ status }: Outgoing) => status === "waiting" || status === "away" || status === "failed";
    const unsent = outbox.find((one) => one.chatId === chatId && one.instead !== undefined && isHere(one));
    if (unsent) return discard(unsent.key);
    const seq = answer?.seq ?? history[chatId]?.events.findLast(({ body }) => body.kind === "user")?.seq;
    const versions = chats.find(({ id }) => id === chatId)?.versions;
    const ways = versions?.find((one) => one.seq === seq && one.memberId === answer?.memberId)?.ways ?? [];
    const before = ways[ways.indexOf(null) - 1];
    if (before) void takeWay(chatId, before).catch((error: unknown) => showNotice(text.ways.failed(problemText(error))));
  };
  showNotice(text.said.putAside, { label: text.actions.undo, run: takeBack });
}

interface AnswerActsProps {
  lane: Lane;
  round: Round;
  versions?: Versions;
  /** At the last answers they are always in sight. */
  stays: boolean;
}

/** Under an answer that is over, where one has come to its end. The place is kept, so nothing moves when they come. */
export function AnswerActs({ lane, round, versions, stays }: AnswerActsProps) {
  const { chat, member, name } = usePeople();
  const way = useWay(chat.id);
  const canSay = useCanSay();
  const living = useLivingStore();
  const [isAsked, setAsked] = useState(false);
  const { memberId } = lane;
  const who = name(memberId);
  const words = saidIn(lane);
  const seq = round.question?.seq;
  const canAnswer = canSay && seq !== undefined && member(memberId) !== undefined;
  if (!words && !canAnswer && !versions) return null;

  const answerAnew = async (isSure = false) => {
    const now = living.get();
    const { stops, later } = asideOf(now.thread, now.chat.members, seq!, memberId);
    // Nobody is stopped without a word.
    if (stops.length > 0 && !isSure) {
      const names = stops.map(({ id }) => name(id));
      return showNotice(text.said.stops(names), { label: text.said.anew, run: () => void answerAnew(true) });
    }
    setAsked(true);
    try {
      await answerMessage(memberId, { key: newKey(), seq: seq!, way });
      if (later > 0) tellOfRest(chat.id, { seq: seq!, memberId });
    } catch (error) {
      showNotice(text.said.askFailed(who, problemText(error)));
    }
    setAsked(false);
  };

  return (
    <div className="-mx-1.5 -mt-0.5 -mb-1.5 flex items-center pointer-coarse:-mx-3.5 pointer-coarse:-my-2.5">
      {versions ? <Ways versions={versions} label={text.ways.ofAnswer(who)} /> : null}
      <div className={cn("flex items-center", !stays && shy)}>
        {words ? (
          <Tip label={text.said.copy} inRow>
            <CopyButton value={() => copyBoth({ text: words, html: formatted(words) })} label={text.said.copyAnswer(who)} className={small} />
          </Tip>
        ) : null}
        {canAnswer ? (
          <Tip label={text.said.anew} more={lane.events.some(hasWritten) ? text.said.filesStay : undefined} inRow>
            <Button variant="ghost" size="icon" disabled={isAsked} aria-label={text.said.anewOf(who)} onClick={() => void answerAnew()} className={small}>
              <RotateCw />
            </Button>
          </Tip>
        ) : null}
        {words || canAnswer || isAnswered(round) ? (
          <MoreButton label={text.said.actsOfAnswer(who)} align="start" className={small}>
            <ActsOfAnswer lane={lane} round={round} />
          </MoreButton>
        ) : null}
        {/* The scroll of the chat listens to it, and marks what is longer than the view (src/thread/along.ts) */}
        <Button
          variant="ghost"
          size="compact"
          data-to-beginning
          aria-label={text.said.toBeginningOf(who)}
          className="hidden h-7 gap-1 px-2 text-muted-foreground group-data-tall/said:inline-flex pointer-coarse:h-control [&_svg]:size-4"
        >
          <ArrowUp />
          {text.said.toBeginning}
        </Button>
      </div>
    </div>
  );
}

/** What else can be done with an answer, in its open menu. */
function ActsOfAnswer({ lane, round }: { lane: Lane; round: Round }) {
  const { chat, member, name } = usePeople();
  const way = useWay(chat.id);
  const canSay = useCanSay();
  const branch = useBranch();
  const { memberId } = lane;
  const here = member(memberId);
  const words = saidIn(lane);
  const outcome = outcomeOf(lane);
  const copies: MenuAction[] = [
    ...(words ? [{ label: text.said.bare, icon: RemoveFormatting, run: () => void copyWithWord(bare(words)) }] : []),
    ...(outcome
      ? [{ label: text.said.outcome, icon: ListEnd, run: () => void copyWithWord({ text: outcome, html: formatted(outcome) }) }]
      : []),
    ...copyOfRound(round, name),
  ];
  const { question } = round;
  if (!canSay || !question || !here) return <MenuItems groups={[copies]} />;
  const from = { seq: question.seq, answers: true, way };
  const chats: MenuAction[] = [
    { label: text.branch.here, icon: Split, run: () => void branch(from) },
    ...(chat.members.length > 1
      ? [{ label: text.branch.only(name(memberId)), icon: marks[here.provider], run: () => void branch({ ...from, only: memberId }) }]
      : []),
  ];
  return <MenuItems groups={[copies, chats]} />;
}

interface MessageActsProps {
  words: string;
  round: Round;
  /** It is the last one, and the keys lead to it. */
  isLast: boolean;
  /** When it was said. It stands where they come. */
  children: ReactNode;
}

/** In the corner of one's own message. On a phone it is one button beside the time, because the words need the room. */
export function MessageActs({ words, round, isLast, children }: MessageActsProps) {
  const { chat } = usePeople();
  const canSay = useCanSay();
  const { question } = round;
  const canChange = canSay && question !== undefined;
  if (!words && !canChange && !isAnswered(round)) return children;
  return (
    <span className="relative flex items-center justify-end pointer-fine:min-w-21">
      <span className={yields}>{children}</span>
      <span
        className={cn(
          "absolute -end-1.5 flex items-center pointer-coarse:static pointer-coarse:-my-2.5 pointer-coarse:-ms-2 pointer-coarse:-me-3.5",
          shy,
        )}
      >
        {words ? (
          <Tip label={text.said.copy} inRow>
            <CopyButton value={words} label={text.said.copyMine} className={cn(small, "pointer-coarse:hidden")} />
          </Tip>
        ) : null}
        {canChange ? (
          <Tip label={text.said.change} keys={isLast ? "Esc Esc" : undefined} inRow>
            <Button
              variant="ghost"
              size="icon"
              data-change={question.seq}
              aria-label={text.said.changeMine}
              onClick={() => beginChange(question, idsOf(chat))}
              onKeyDown={walk}
              className={cn(small, "pointer-coarse:hidden")}
            >
              <PencilLine />
            </Button>
          </Tip>
        ) : null}
        <MoreButton label={text.said.actsOfMine} className={small}>
          <ActsOfMessage words={words} round={round} />
        </MoreButton>
      </span>
    </span>
  );
}

const idsOf = ({ members }: Chat) => members.map(({ id }) => id);

/** What can be done with one's own message, in its open menu. */
function ActsOfMessage({ words, round }: { words: string; round: Round }) {
  const { name } = usePeople();
  const { chat, thread } = useLiving();
  const way = useWay(chat.id);
  const canSay = useCanSay();
  const branch = useBranch();
  const others = useOthers(round, way);
  const overlay = useOverlay();
  const isKept = useSetting("filesBack", unlessNo);
  const act = (label: string, icon: MenuAction["icon"], run: () => void, more?: Partial<MenuAction>): MenuAction => ({ label, icon, run, ...more });
  const copies = [...(words ? [act(text.said.copyMine, Copy, () => void copyWithWord(words))] : []), ...copyOfRound(round, name)];
  const { question } = round;
  if (!canSay || !question) return <MenuItems groups={[copies]} />;

  const change = () => beginChange(question, idsOf(chat));
  const sendAgain = () => {
    const { stops, later } = asideOf(thread, chat.members, question.seq);
    // Whom it would stop is said before, and the form has the words for that.
    if (stops.length > 0) return change();
    sendOnceMore(question, chat.members, way);
    toNextField();
    if (later > 0) tellOfRest(chat.id);
  };
  const anew = [
    act(text.said.change, PencilLine, change, { takesFocus: true }),
    act(text.said.sendAgain, RotateCw, sendAgain, { takesFocus: true }),
    ...(isKept && hasDeedsAfter(thread, question.seq)
      ? [act(text.before.act, FileClock, () => overlay.open("files-back", String(question.seq)))]
      : []),
    act(text.branch.here, Split, () => void branch({ seq: question.seq, way }, question)),
  ];
  return <MenuItems groups={[copies, anew, others.map(({ name, provider, ask }) => act(text.said.askToo(name), marks[provider], ask))]} />;
}

/** The buttons that lead into one's own messages, as far as they are drawn. On a touch screen there are none. */
const ownMessages = () => [...document.querySelectorAll<HTMLElement>("[data-change]")].filter((one) => one.offsetParent !== null);

/** From one's last message to the ones before it and back, as in the terminals of the programs. After the last one comes the field. */
function walk(event: KeyboardEvent<HTMLElement>) {
  const { key, currentTarget, metaKey, ctrlKey, altKey } = event;
  if (metaKey || ctrlKey || altKey || !["ArrowUp", "ArrowDown", "Escape"].includes(key)) return;
  event.preventDefault();
  const all = ownMessages();
  const next = key === "Escape" ? undefined : all[all.indexOf(currentTarget) + (key === "ArrowUp" ? -1 : 1)];
  if (next) goTo(next);
  else if (key !== "ArrowUp") toNextField();
}

function goTo(button: HTMLElement) {
  button.focus({ preventScroll: true });
  button.closest("article")?.scrollIntoView({ block: "nearest" });
}

/** To one's last message. False when there is none that could be changed. */
export function toOwnMessages(): boolean {
  const last = ownMessages().at(-1);
  if (last) goTo(last);
  return last !== undefined;
}
