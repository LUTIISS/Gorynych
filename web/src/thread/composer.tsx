import { AlarmClock, ArrowUp, CornerDownRight, ListEnd } from "lucide-react";
import { type CSSProperties, type FormEvent, type KeyboardEvent, lazy, Suspense, useId, useRef, useState } from "react";
import { useSearchParams } from "wouter";
import type { Member } from "@/api/types";
import { backIntoField } from "@/before/back-into-field";
import { type Choice, NONE } from "@/before/before";
import { useFilesBefore } from "@/before/use-files-before";
import { OtherDraft } from "@/begun/other-draft";
import { chainOfChat } from "@/bounds/bounds";
import { useBoundsHere } from "@/bounds/use-bounds-here";
import type { Bubble } from "@/bubbles/bubbles";
import { useNextWords } from "@/bubbles/use-next-words";
import { askToRepeat } from "@/clock/wish";
import { useBaked } from "@/chronicle/use-baked";
import { readCompanion } from "@/companion/mood";
import { useIsOut } from "@/companion/outside";
import { Extra } from "@/components/broken";
import { ModeAnnouncer, ModeButton } from "@/components/mode-button";
import { Button } from "@/components/ui/button";
import { WithContextMenu } from "@/components/ui/menu";
import { FolderOffer, useFolderOffers } from "@/context/folder-offer";
import { ChosenFiles } from "@/files/chosen-files";
import { ClipButton } from "@/files/clip-button";
import { useFiles } from "@/files/use-files";
import { waiting } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { hasGoneOn } from "@/lib/focus";
import { TOUCH, useMedia, WIDE } from "@/lib/hooks";
import { readMeeting } from "@/meeting/state";
import { mindsBySlash } from "@/mind/by-slash";
import { LaterLine } from "@/mind/later-line";
import { MindAtField, MindsAreNew } from "@/mind/mind-button";
import { useSubjects } from "@/mind/subject";
import { readPresent, seasonOf, stageOf } from "@/present/season";
import { BACK_TAB } from "@/lib/keys";
import { commonMode, nextMode } from "@/lib/modes";
import { useOverlay } from "@/lib/overlay";
import { typeInto } from "@/lib/type-into";
import { AwayLine } from "@/macs/away-line";
import { useMacOf } from "@/macs/everywhere";
import { toOwnMessages } from "@/messages/acts";
import { useWay } from "@/messages/looking";
import { OtherVersion } from "@/messages/other-version";
import { useBeside } from "@/papers/here";
import { RoomLine } from "@/shell/room-line";
import { atWork, stopAll } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { keeper, useDraft } from "@/state/drafts";
import { useTakesWords } from "@/state/field";
import { chooseMinds } from "@/state/minds";
import { chooseMode, SETTLE, useModeOf } from "@/state/modes";
import { atEnd } from "@/state/reading";
import { sendMessage } from "@/state/send";
import { unlessNo, useSetting } from "@/state/settings";
import { useKeysOf, useShortcut } from "@/state/shortcuts";
import { useStore } from "@/state/store";
import { knows } from "@/slash/find";
import { ROOM_FOR_SLASH, SlashButton } from "@/slash/slash-button";
import { useSlash } from "@/slash/use-slash";
import { useIsCalled } from "@/thread/asks-by-keys";
import { Dock } from "@/thread/dock";
import { LeftRunning } from "@/thread/left-running";
import { MemberChips, StopButton, StopHere, useStopsHere } from "@/thread/member-chip";
import { MessageBox } from "@/thread/message-box";
import { usePeople } from "@/thread/people";
import { afterSending, choiceOf, isChosen, type Recipients, recipientsOf, toggle } from "@/together/recipients";
import { text } from "@/text";
import { BroughtCard } from "@/trust/brought-card";
import { useBroughtNow } from "@/trust/use-brought";
import { useVoice } from "@/voice/use-voice";
import { VoiceBar } from "@/voice/voice-bar";
import { VoiceButton } from "@/voice/voice-button";
import { useEnter } from "@/waiting/enter";
import { useLine } from "@/waiting/line-card";
import { hasToWait, isCall } from "@/waiting/waiting";

/** Whoever has no companion loads none. */
const OverTheField = lazy(() => import("@/companion/companion"));
/** Only in the first chat there is. */
const Introduction = lazy(() => import("@/meeting/introduction"));
/** Only in a few weeks of the year. */
const Present = lazy(() => import("@/present/present"));
const Baked = lazy(() => import("@/chronicle/baked"));

const idsOf = (members: Member[]) => members.map(({ id }) => id);

/** Two presses that belong together, in milliseconds. */
const TWICE = 800;

export function Composer() {
  const { chat, name } = usePeople();
  const { members } = chat;
  const overlay = useOverlay();
  // Not in the component: it has to be there after a reload and on every other device, and may be changed from there.
  const draft = useDraft(chat.id);
  const words = draft?.words ?? "";
  const recipients = recipientsOf(draft?.choice);
  const at = useSearchParams()[0].get("at");
  const isCalled = useIsCalled();
  const modeOf = useModeOf();
  const bounds = useBoundsHere(chainOfChat(chat));
  const way = useWay(chat.id);
  // An older version can go on with the files that it had. Whoever looks at another one is asked anew.
  const [returns, setReturns] = useState<{ way?: string; choice: Choice }>({ choice: NONE });
  const isKept = useSetting("filesBack", unlessNo);
  const back = useFilesBefore(
    chat.id,
    isKept && way !== undefined ? { way } : undefined,
    returns.way === way ? returns.choice : NONE,
    (choice) => setReturns({ way, choice }),
  );
  const backTab = useKeysOf()("mode") === BACK_TAB;
  const hint = useId();

  const write = (next: string) => keeper.write(chat.id, { words: next });
  const setRecipients = (next: Recipients) => keeper.write(chat.id, { choice: choiceOf(next) });

  const project = useData((data) => data.projects.find(({ id }) => id === chat.projectId));
  const names = [...members.map(({ id }) => name(id)), project?.name ?? ""];
  const voice = useVoice({ place: chat.id, names, onChange: write, onSubmit: () => send() });
  const offers = useFolderOffers();
  const files = useFiles(chat.id, voice.id, project && offers.take);
  const hasFiles = files.files.length > 0;
  // What can be called there, and how its agents may go about it, is a matter of that Mac.
  const mac = useMacOf(chat.id);
  // Alone in the chat, there is nobody to check, and nobody else to talk to.
  const checker = members.length > 1 ? chat.check?.by : undefined;
  const chosen = members.filter(({ id }) => isChosen(recipients, id, checker));
  const everybody = useSubjects(members, name);
  const [isMindOpen, setMindOpen] = useState(false);
  const slash = useSlash({
    id: voice.id,
    projectId: mac ? undefined : chat.projectId,
    providers: members.map(({ provider }) => provider),
    value: words,
    write,
    own: mac ? undefined : mindsBySlash(everybody.filter(({ id }) => isChosen(recipients, id, checker)), chooseMinds, () => setMindOpen(true)),
  });

  // A skill of one program would only be strange words to another.
  const able = chosen.filter(({ provider }) => knows(slash.skill, provider));
  const to = idsOf(able);
  const ready = to.length > 0 && (words.trim() !== "" || hasFiles);

  // While somebody is at work there are two ways: into the line, or into the running work. A command only waits. In another
  // version of the chat nobody is at work.
  const enter = useEnter();
  const hasTwoWays = ready && way === undefined && hasToWait(chat, to) && !isCall({ text: words.trim() });

  /** The quick reply that was put into the field last. */
  const taken = useRef<string>(undefined);
  const send = (event?: FormEvent, otherWay = false) => {
    event?.preventDefault();
    if (!ready) return;
    if (!hasFiles && slash.does(words)) return write("");
    const offered = words.trim() === taken.current && !hasFiles;
    const now = hasTwoWays && enter.saysNow !== otherWay;
    void sendMessage(chat.id, words.trim(), to, {
      filesOf: chat.id,
      offered,
      now,
      begun: keeper.take(chat.id),
      way,
      returns: back.wish,
      onOutdated(message, problem) {
        const isHere = backIntoField(message, problem);
        if (isHere) back.again();
        return isHere;
      },
    });
    setRecipients(afterSending(recipients));
    // Whoever has pressed the button goes on writing. A finger decides by itself whether the keyboard comes.
    if (!matchMedia(TOUCH).matches) field()?.focus({ preventScroll: true });
  };

  const field = () => document.getElementById(voice.id) as HTMLTextAreaElement | null;
  // A line of the overview, the address of a task, a page of a file: it goes under what stands here already. The name of a file
  // goes on with the sentence.
  const takeMore = (more: string, whom?: string, inLine = false) => {
    if (members.length > 1 && members.some(({ id }) => id === whom)) setRecipients({ ...recipients, once: [whom!] });
    const box = field();
    const { length } = words.trimEnd();
    const between = length === 0 ? "" : inLine ? " " : "\n";
    if (box) typeInto(box, `${between}${more}`, { from: length, to: words.length }, write);
  };
  useTakesWords(members.length > 0 ? takeMore : undefined);
  const isWaiting = useData(({ outbox }) =>
    outbox.some(({ chatId, status }) => chatId === chat.id && (status === "waiting" || status === "away")),
  );
  const line = useLine(() => field()?.focus({ preventScroll: true }));
  const takeBubble = (bubble: Bubble) => {
    taken.current = bubble.words;
    if (bubble.to) setRecipients({ ...recipients, once: bubble.to });
    const box = field();
    if (box) typeInto(box, bubble.words, { from: 0, to: 0 }, write);
  };
  const next = useNextWords({
    isEmpty: words === "" && !hasFiles && !isWaiting && !line.isShown && voice.phase.name === "idle" && way === undefined,
    onTake: takeBubble,
    onSend(bubble) {
      const skill = slash.skillIn(bubble.words);
      const whom = members.filter(({ id, provider }) => (bubble.to ?? idsOf(chosen)).includes(id) && knows(skill, provider));
      // With nobody to hear it, it waits in the field.
      if (whom.length === 0) return takeBubble(bubble);
      void sendMessage(chat.id, bubble.words, idsOf(whom), { offered: true });
      setRecipients(afterSending(recipients));
      if (!matchMedia(TOUCH).matches) field()?.focus({ preventScroll: true });
    },
    onLeave: () => field()?.focus({ preventScroll: true }),
  });
  const hasPaper = useBeside() !== undefined;
  /** When Escape was pressed last in the empty field. The first one only says that Shift+Tab leads out of it. */
  const escaped = useRef(Number.NEGATIVE_INFINITY);
  const goBack = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing || words !== "" || hasFiles) return false;
    // The first one closes the file beside the chat, and says nothing yet.
    if (hasPaper) return false;
    const isSecond = event.timeStamp - escaped.current < TWICE;
    escaped.current = isSecond ? Number.NEGATIVE_INFINITY : event.timeStamp;
    if (!isSecond || !toOwnMessages()) return false;
    event.preventDefault();
    return true;
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) =>
    slash.field.onKey(event) || next.onKey(event) || (words === "" && line.onKey(event)) || goBack(event);

  // With nobody chosen there is nobody to set, but the button stays: the chips next to it must not run from the finger.
  const subjects = to.length > 0 ? able : members;
  const mode = commonMode(subjects.map(modeOf));
  const goRound = to.length > 0 && !mac ? () => chooseMode(to, nextMode(mode), SETTLE) : undefined;
  useShortcut("mode", goRound);
  const minds = everybody.filter(({ id }) => subjects.some((member) => member.id === id));
  useShortcut("mind", mac ? undefined : () => setMindOpen(true));
  useShortcut("stop", atWork(chat).length > 0 ? () => stopAll(chat) : undefined);
  const stopsHere = useStopsHere(words === "" && !hasFiles && members.some(({ state }) => state !== "idle"));

  if (members.length === 0) {
    return (
      <Dock>
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3.5">
          <p className="min-w-0 flex-1 basis-lane text-small text-soft-foreground">{text.composer.noMembers}</p>
          <Button variant="primary" onClick={() => overlay.open("settings")}>
            {text.composer.addMember}
          </Button>
        </div>
      </Dock>
    );
  }

  const several = members.length > 1;
  const [only] = members;
  const otherWay = {
    label: enter.saysNow ? text.line.toLine : text.line.nowText,
    icon: enter.saysNow ? ListEnd : CornerDownRight,
    run: () => send(undefined, true),
  };
  const repeat = {
    label: text.clock.actionThis,
    icon: AlarmClock,
    run: () => askToRepeat({ chatId: chat.id, words: words.trim(), to, onKept: () => write("") }),
  };

  const onlySome = slash.skill !== undefined && able.length < chosen.length;
  const isAskedAboutFolder = useBroughtNow(chat.id)?.state === "asks";
  const isEdgeFree = useEdge(members, subjects.some(({ later }) => later) || onlySome || way !== undefined || isAskedAboutFolder);
  const who = useSetting("companion", readCompanion);
  const isOut = useIsOut();
  const companion = isEdgeFree && who !== "none" && !isOut ? who : undefined;
  // Not only while the end of the chat is seen, as he is: a row that comes and goes would move that end itself.
  const isRoomy = useMedia(WIDE);
  const isMeeting = useSetting("meeting", readMeeting) === chat.id && isRoomy;
  const present = useSetting("present", readPresent);
  const year = isRoomy && !isMeeting ? seasonOf(new Date()) : undefined;
  const hasBox = year !== undefined && isEdgeFree && stageOf(present, year) === "closed";
  /** What stands on the edge, in rem. The quick replies end before it. */
  const edge = (companion ? 5.25 : 0) + (hasBox ? 3 : 0);
  const baked = useBaked(chat, words !== "" || isMeeting);
  /** With what he has brought from the oven. */
  const onEdge = edge + (baked && companion ? 3 : 0);

  return (
    <Dock>
      {/* What is offered lies above all of this, or it would cover a word about somebody who cannot answer */}
      <div className="relative flex flex-col gap-2" style={{ "--taken": `${onEdge}rem` } as CSSProperties}>
        {next.list}
        {/* On the edge of whatever is the highest here: the field, or the line of messages that wait */}
        {companion ? (
          <Extra where="companion">
            <OverTheField key={chat.id} who={companion} isTyping={words !== ""} />
          </Extra>
        ) : null}
        {year !== undefined ? (
          <Extra where="present">
            <Present year={year} isFree={isEdgeFree} hasCompanion={companion !== undefined} />
          </Extra>
        ) : null}
        <AwayLine chat={chat} />
        {baked ? (
          <Suspense>
            <Baked {...baked} beside={companion ? edge : undefined} />
          </Suspense>
        ) : null}
        <OtherVersion isShown={way !== undefined} back={back} />
        {mac ? null : <RoomLine />}
        <LeftRunning chatId={chat.id} />
        <SignedOut members={members} />
        {mac ? null : <BroughtCard chat={chat} onLeave={() => field()?.focus({ preventScroll: true })} />}
        {mac ? null : <MindsAreNew key={chat.id} subjects={minds} onLook={() => setMindOpen(true)} />}
        <LaterLine members={subjects} minds={minds} />
        {slash.skill && onlySome ? (
          <OnlySome skill={slash.skill.name} members={members} able={able} chosen={chosen} only={slash.skill.only} />
        ) : null}
        <OtherDraft place={chat.id} />
        {line.card}
        {isMeeting ? (
          <Extra where="introduction">
            <Introduction chat={chat} />
          </Extra>
        ) : null}
        <div className="relative">
          {slash.list}
          <form
            onSubmit={send}
            className="relative @container rounded-2xl border bg-card transition-colors duration-150 focus-within:border-input"
          >
            {offers.first && project ? <FolderOffer folder={offers.first} project={project} onDone={offers.done} /> : null}
            <ChosenFiles files={files} field={voice.id} />
            <div className="relative">
              <MessageBox
                {...slash.field}
                id={voice.id}
                voice={voice}
                name="message"
                aria-label={text.composer.label}
                aria-describedby={backTab || next.isShown || line.isShown ? hint : undefined}
                placeholder={placeholderFor(to.map(name), members.length)}
                value={words}
                onChange={(typed, cursor) => {
                  write(typed);
                  slash.follow(typed, cursor);
                }}
                onKey={onKey}
                onSubmit={(withCommand) => send(undefined, withCommand)}
                waits={at !== null || (isCalled && waiting(chat).length > 0) || hasGoneOn()}
                onShiftTab={backTab ? goRound : undefined}
                enterKeyHint="enter"
                autoComplete="off"
                className={cn("px-3.5 pt-3 pb-2 md:px-4", words === "" && ROOM_FOR_SLASH)}
              />
              {mac ? null : <SlashButton slash={slash} isEmpty={words === ""} />}
            </div>
            <span id={hint} hidden>
              {backTab && !mac ? text.mode.howToLeave : null} {next.isShown ? text.bubbles.howToReach : null}{" "}
              {line.isShown ? text.line.howToReach : null}
            </span>
            <VoiceBar voice={voice} className="flex items-center gap-1 p-2 pt-0 @max-md:gap-0.5 @max-sm:gap-0">
              <ClipButton onFiles={files.take} />
              {mac ? null : (
                <ModeButton
                  mode={mode}
                  onChoose={(next) => chooseMode(to, next)}
                  onEach={() => overlay.open("settings")}
                  disabled={to.length === 0}
                  crowded={several}
                  bounds={bounds}
                />
              )}
              {mac ? null : (
                <MindAtField
                  subjects={minds}
                  onChoose={chooseMinds}
                  isOpen={isMindOpen}
                  onOpen={setMindOpen}
                />
              )}
              <ModeAnnouncer mode={mode} />
              {several ? (
                <MemberChips to={to} checker={checker} onToggle={(id) => setRecipients(toggle(recipients, id, idsOf(members), checker))} />
              ) : (
                <span className="flex-1" />
              )}
              {!several && only && only.state !== "idle" ? (
                <StopButton member={only} name={name(only.id)} className={cn(stopsHere && "@max-md:hidden")} />
              ) : null}
              <VoiceButton voice={voice} />
              {stopsHere ? <StopHere chat={chat} className="@md:hidden" /> : null}
              {/* The clock says words and cannot hand over files */}
              <WithContextMenu groups={[hasTwoWays ? [otherWay] : [], ready && !hasFiles && !mac ? [repeat] : []].filter((group) => group.length > 0)}>
                <Button
                  type="submit"
                  variant="primary"
                  size="icon"
                  className={cn("rounded-full", stopsHere && "@max-md:hidden")}
                  disabled={!ready}
                  aria-label={text.composer.send}
                  title={hasTwoWays ? text.line.twoWays(enter.line, enter.now) : undefined}
                >
                  <ArrowUp />
                </Button>
              </WithContextMenu>
            </VoiceBar>
          </form>
        </div>
      </div>
    </Dock>
  );
}

/** Says in words who will answer. More than two names do not fit on a phone. */
function placeholderFor(names: string[], everyone: number): string {
  if (names.length === 0) return text.composer.nobody;
  if (names.length <= 2) return text.composer.placeholder(names);
  return names.length === everyone ? text.composer.forAll : text.composer.forSome(names.length);
}

interface OnlySomeProps {
  /** Its name. */
  skill: string;
  only: string[];
  members: Member[];
  able: Member[];
  chosen: Member[];
}

/** What is called is known to one program only, so the others are left out of this message, and that is said. */
function OnlySome({ skill, only, members, able, chosen }: OnlySomeProps) {
  const { name } = usePeople();
  const nameAll = (list: Member[]) => list.map(({ id }) => name(id));
  const others = chosen.filter((member) => !able.includes(member));
  return (
    <p role="status" className="px-3.5 text-small text-muted-foreground md:px-4">
      {able.length > 0
        ? text.slash.onlySome(skill, nameAll(able), nameAll(others))
        : text.slash.nobody(skill, nameAll(members.filter(({ provider }) => only.includes(provider))))}
    </p>
  );
}

/**
 * Whether somebody can stand on the edge of the field. Never where there is something to read: a notice has the same place, and once
 * the person has gone up in the chat, its words go by there. Without a wide window there is no room at all.
 */
function useEdge(members: Member[], isTold: boolean): boolean {
  const isWide = useMedia(WIDE);
  const isEndSeen = useStore(atEnd, (seen) => seen);
  const isOut = useData(({ accounts }) => accounts.some(({ id, status }) => status === "signed_out" && members.some(({ accountId }) => accountId === id)));
  return isWide && isEndSeen && !isTold && !isOut;
}

/** A member whose sign-in has ended cannot answer, and that is better known before the message is written. */
function SignedOut({ members }: { members: Member[] }) {
  const { name } = usePeople();
  const overlay = useOverlay();
  const accounts = useData((data) => data.accounts);
  const out = members.filter(({ accountId }) => accounts.find(({ id }) => id === accountId)?.status === "signed_out");
  return out.map((member) => (
    <div key={member.id} className="flex items-center gap-3 rounded-xl bg-warning-tint py-1 ps-3.5 pe-1 text-small text-warning">
      <p className="min-w-0 flex-1">{text.composer.signedOut(name(member.id))}</p>
      <Button variant="ghost" size="compact" className="text-warning" onClick={() => overlay.open("sign-in", member.accountId)}>
        {text.accounts.signIn}
      </Button>
    </div>
  ));
}
