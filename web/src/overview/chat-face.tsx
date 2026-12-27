import {
  BookOpen,
  Copy,
  FilePen,
  Files,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  History,
  Hourglass,
  ListEnd,
  type LucideIcon,
  MessageSquarePlus,
  Paperclip,
  Timer,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import type { Brief, Chat, Traces } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { waiting, waitingIds } from "@/lib/chats";
import { copyText } from "@/lib/clipboard";
import { cn } from "@/lib/cn";
import { copyWithWord } from "@/lib/copy";
import { useNow } from "@/lib/hooks";
import { shortName } from "@/lib/names";
import { useOverlay } from "@/lib/overlay";
import { span } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { chatAddress, historyAddress, isAlone } from "@/lib/windows";
import { Coming } from "@/overview/at-hand";
import { briefs, lookAgain, useBrief, useFreshBrief, useTraces, write } from "@/overview/brief";
import { type Say, SheetContext, useSheet } from "@/overview/context";
import { ABOUT } from "@/overview/edits";
import { ItemList } from "@/overview/items";
import { LineField } from "@/overview/line-field";
import { asOneLine, shownLine } from "@/overview/lines";
import { asMarkdown } from "@/overview/markdown";
import { cover, Row } from "@/overview/row";
import { FirstTime, NotLoaded, NotWritten } from "@/overview/states";
import { useAnswering } from "@/overview/take-over";
import { groups, isIn, type PaperGroup } from "@/papers/groups";
import { papersOfChats } from "@/papers/of-chat";
import { useBeginChat } from "@/project/begin-chat";
import { peopleOf } from "@/shell/chat-row";
import { titleOf } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { openAsks } from "@/thread/rounds";
import { text } from "@/text";
import { headOf } from "@/waiting/line-card";
import { reasonOf } from "@/waiting/waiting";

interface ChatFaceProps {
  chat: Chat;
  say: Say | undefined;
  /** Where the overview lies over the chat it makes way first. */
  leave?(then: () => void): void;
}

/** So many lines of what is done are enough to know where one is. The rest comes with a press. */
const DONE = 4;
const DECIDED = 3;

/**
 * Here a finished piece of work is taken over, in the order in which somebody asks who comes back to it: does it want something from
 * me, what has come of it, what do I have to look at and to decide, what comes next. Then how it came to that.
 */
export function ChatFace({ chat, say, leave }: ChatFaceProps) {
  useFreshBrief(chat);
  const { brief, problem, unsaved } = useBrief(chat.id);
  const [, navigate] = useLocation();
  const isSlow = useSlow(brief === undefined);
  const latest = useRef(leave);
  latest.current = leave;
  const sheet = useMemo(() => {
    const goTo = (seq: number) => {
      // The time makes the same place another goal each time.
      const state = { jump: { words: "", time: Date.now() } };
      const go = () => navigate(chatAddress(chat.id, seq, isAlone()), { state });
      if (latest.current) latest.current(go);
      else go();
    };
    return { lines: briefs.linesOf(chat.id), say, goTo };
  }, [chat.id, say, navigate]);
  const traces = useTraces(chat);
  const check = useAnswering(chat, "check", brief?.check);
  const decide = useAnswering(chat, "decide", brief?.decide);
  // As it was when the overview came. What is ticked after that stays under the hand.
  const behind = useMemo(() => new Set(brief?.left.filter(({ done }) => done).map(({ id }) => id)), [chat.id, brief?.at]);
  const words = text.overview;
  const isThere = brief?.at !== undefined;
  const steps = brief?.left ?? [];

  return (
    <SheetContext value={sheet}>
      <Waits chat={chat} />
      {problem === undefined ? null : <NotLoaded problem={problem} onRetry={() => lookAgain(chat.id)} />}
      {brief?.problem && !brief.making ? (
        <NotWritten problem={brief.problem} onRetry={() => void write(chat.id)} />
      ) : null}
      {brief === undefined && problem === undefined && isSlow ? (
        <div className="p-4">
          <Coming lines={3} />
        </div>
      ) : null}
      {chat.deletedAt ? null : (
        <FirstTime
          sheet={brief}
          making={words.chat.making}
          none={words.chat.none}
          willWrite={words.chat.willWrite}
          onMake={() => void write(chat.id)}
        />
      )}
      {isThere && (brief.stands || brief.outcome) ? (
        <div className="flex flex-col gap-1 px-4 py-3">
          {brief.stands ? <p className="font-medium text-pretty wrap-anywhere">{shownLine(brief.stands)}</p> : null}
          {brief.outcome ? <p className="text-small text-soft-foreground text-pretty wrap-anywhere">{shownLine(brief.outcome)}</p> : null}
        </div>
      ) : null}
      {check.items.length > 0 ? (
        <Theme name={words.lists.check}>
          <ItemList list="check" {...check} unsaved={unsaved} />
        </Theme>
      ) : null}
      {decide.items.length > 0 ? (
        <Theme name={words.lists.decide}>
          <ItemList list="decide" {...decide} unsaved={unsaved} mark="question" />
        </Theme>
      ) : null}
      {isThere || steps.length ? (
        <Theme name={words.lists.left} aside={behind.size > 0 ? words.chat.steps(steps.filter(({ done }) => done).length, steps.length) : undefined}>
          <ItemList list="left" items={steps} unsaved={unsaved} behind={behind} />
        </Theme>
      ) : null}
      {brief?.done.length ? (
        <Theme name={words.lists.done}>
          <ItemList list="done" items={brief.done} unsaved={unsaved} mark="done" most={DONE} />
        </Theme>
      ) : null}
      {brief?.decided.length ? (
        <Theme name={words.lists.decided}>
          <ItemList list="decided" items={brief.decided} unsaved={unsaved} mark="dot" most={DECIDED} />
        </Theme>
      ) : null}
      {isThere ? (
        <Theme name={words.chat.aboutShort}>
          <About about={brief.about} problem={unsaved[ABOUT]} />
        </Theme>
      ) : null}
      <FilesOfIt chat={chat} />
      <Behind chat={chat} traces={traces} leave={leave} />
      {isThere ? <HandOver chat={chat} brief={brief} traces={traces} leave={leave} /> : null}
    </SheetContext>
  );
}

interface HandOverProps extends Pick<ChatFaceProps, "chat" | "leave"> {
  brief: Brief;
  traces: Traces | undefined;
}

/** Whoever has read it may pass it on: to a colleague, or to an agent who begins anew and knows nothing yet. */
function HandOver({ chat, brief, traces, leave }: HandOverProps) {
  const begin = useBeginChat();
  const words = text.overview.chat;
  const all = () => asMarkdown({ title: titleOf(chat), brief, traces });
  const goOn = () => begin({ projectId: chat.projectId, folder: chat.folder, words: `${words.goOnWords}\n\n${all()}` });
  return (
    <div className="flex flex-wrap gap-x-2 border-t px-1.5 py-2">
      <CopyButton worded value={() => copyText(all())} label={words.copy} variant="ghost" size="compact" />
      {/* A window of one chat leads nowhere else */}
      {isAlone() ? null : (
        <Button variant="ghost" size="compact" onClick={() => (leave ? leave(goOn) : goOn())}>
          <MessageSquarePlus />
          {words.goOn}
        </Button>
      )}
    </div>
  );
}

/** One theme with its name over it, and beside the name how far it is. */
function Theme({ name, aside, children }: { name: string; aside?: string; children: ReactNode }) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="border-t px-4 py-2">
      <div className="flex items-baseline justify-between gap-2 pt-1.5 pb-1 ps-6 text-small text-muted-foreground">
        <h3 id={heading} className="font-medium">
          {name}
        </h3>
        {aside ? <span className="tabular-nums">{aside}</span> : null}
      </div>
      <div className="pb-1.5">{children}</div>
    </section>
  );
}

/** Why messages that were already said do not go on by themselves. For a limit that comes back nobody has to do anything. */
function stuck(chat: Chat, now: number): string | undefined {
  const [first] = chat.line ?? [];
  if (!first || !chat.held || chat.held.goesOn) return undefined;
  const names = (ids: string[]) =>
    chat.members.filter(({ id }) => ids.includes(id)).map((member) => shortName(member, chat.members));
  return headOf(reasonOf(chat, first), "one", names, now);
}

/**
 * What does not go on without the person: something that an agent has asked, which a press leads to, and a line of messages that
 * stands still. It comes before everything else.
 */
function Waits({ chat }: { chat: Chat }) {
  const { goTo } = useSheet();
  const now = useNow();
  const events = useData((data) => data.history[chat.id]?.events);
  const ids = waitingIds(chat);
  const why = stuck(chat, now);
  if (ids.size === 0 && !why) return null;
  const asks = openAsks(events ?? [], ids);
  const words = text.overview.chat;
  return (
    <section aria-label={words.needsYou} className="border-b bg-warning-tint px-4 py-2">
      <ul>
        {why ? (
          <Row mark={<ListEnd aria-hidden="true" className="text-warning" />} isAlive={false}>
            <p className="font-medium text-warning">{why}</p>
            <p>{text.line.count(chat.line?.length ?? 0)}</p>
          </Row>
        ) : null}
        {ids.size > 0 && asks.length === 0 ? (
          <Row mark={<Hourglass aria-hidden="true" className="text-warning" />} isAlive={false}>
            {peopleOf(chat)}
          </Row>
        ) : null}
        {asks.map(({ seq, body }) => {
          const asked = body.questions?.[0]?.question ?? body.title;
          return (
            <Row key={seq} mark={<Hourglass aria-hidden="true" className="text-warning" />}>
              <p className="font-medium text-warning">{waiting(chat).length > 1 ? words.waits : peopleOf(chat)}</p>
              <p className="line-clamp-2 wrap-anywhere">{shownLine(asked)}</p>
              <button type="button" aria-label={words.answer(shownLine(asked))} onClick={() => goTo?.(seq)} className={cover} />
            </Row>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The sentence with which it begins. A press corrects it, and without words the model says it again. `problem`: why the Mac has
 * not taken what was typed.
 */
function About({ about, problem }: { about: string; problem: string | undefined }) {
  const { lines } = useSheet();
  const [typed, setTyped] = useState<string>();
  const now = useRef<string>(undefined);
  const type = (next: string | undefined) => {
    now.current = next;
    setTyped(next);
  };
  const save = () => {
    if (now.current === undefined) return;
    const words = asOneLine(now.current);
    type(undefined);
    if (words !== about) lines.edit({ do: "about", text: words });
  };
  // Closing the panel is no reason to lose what is being typed in it.
  const onLeave = useRef(save);
  useEffect(() => {
    onLeave.current = save;
  });
  useEffect(() => () => onLeave.current(), []);
  const words = text.overview.chat;
  if (typed !== undefined) {
    return (
      <LineField
        label={words.about}
        value={typed}
        autoFocus
        onChange={type}
        onEnter={save}
        onEscape={() => type(undefined)}
        onBlur={save}
      />
    );
  }
  if (about === "") return null;
  return (
    <>
      <p className="ps-6 text-small text-soft-foreground text-pretty wrap-anywhere">
        <span
          role="button"
          tabIndex={0}
          data-about={ABOUT}
          title={text.overview.edit}
          onClick={() => type(about)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            type(about);
          }}
          className="cursor-text rounded-sm"
        >
          {shownLine(about)}
        </span>
      </p>
      {problem === undefined ? null : (
        <div className="flex items-center text-small">
          <p role="alert" className="min-w-0 flex-1 text-danger">
            {text.overview.notSaved(problem)}
          </p>
          <Button variant="ghost" size="compact" onClick={() => lines.saveAgain(ABOUT)}>
            {text.common.retry}
          </Button>
          <Button variant="ghost" size="compact" onClick={() => lines.forgetUnsaved(ABOUT)}>
            {text.overview.giveUp}
          </Button>
        </div>
      )}
    </>
  );
}

const sign = "text-muted-foreground";

const signs: Record<PaperGroup, LucideIcon> = { given: Paperclip, used: BookOpen, made: FilePen };

/** The files of the chat, by whose they are: what the person has attached, what agents have read, what they have made. */
function FilesOfIt({ chat }: { chat: Chat }) {
  const overlay = useOverlay();
  const { value } = papersOfChats.useOne(chat.id);
  // Agents touch files all the time. When somebody has finished is soon enough to count them anew.
  const point = useData((data) => data.history[chat.id]?.events.findLast(({ body }) => body.kind === "turn" || body.kind === "user")?.seq);
  useEffect(() => {
    void papersOfChats.load(chat.id, true);
  }, [chat.id, point]);
  if (!value?.length) return null;
  const words = text.papers.ofChat;
  return (
    <Theme name={words.title}>
      <ul>
        {groups.map((group) => {
          const all = value.filter((paper) => isIn(paper, group));
          const Sign = signs[group];
          if (all.length === 0) return null;
          // The names of the documents say more than a number. Code has too many of them.
          const names = all.filter(({ kind }) => kind !== "code").slice(0, 2);
          return (
            <Row key={group} mark={<Sign aria-hidden="true" className={sign} />}>
              <p className="flex justify-between gap-2">
                <span className="truncate">{words.about[group]}</span>
                <span className="text-muted-foreground tabular-nums">{all.length}</span>
              </p>
              {names.length > 0 ? <p className="truncate text-muted-foreground">{names.map(({ name }) => name).join(", ")}</p> : null}
              <button type="button" aria-label={`${words.about[group]}: ${all.length}`} onClick={() => overlay.open("papers", group)} className={cover} />
            </Row>
          );
        })}
      </ul>
    </Theme>
  );
}

/** What the Mac has counted: files, commits, a pull request, time. No model has a word in it. */
function Behind({ chat, traces, leave }: Pick<ChatFaceProps, "chat" | "leave"> & { traces: Traces | undefined }) {
  const { goTo } = useSheet();
  const [, navigate] = useLocation();
  const overlay = useOverlay();
  const [showsAll, setShowsAll] = useState(false);
  const words = text.overview.chat;
  if (!traces || !hasLeft(traces)) return null;
  const { commits, loose, pull, branch, worked } = traces;
  // The branch is only worth a word where it says something: in a working copy of its own.
  const inCopy = chat.folder !== undefined && branch !== undefined;
  const menuOf = (hash: string, subject: string) => {
    const show = () => navigate(historyAddress(chat.projectId, { at: hash }));
    return {
      label: words.commitActions(subject),
      groups: [
        [
          // A window of one chat leads nowhere else.
          ...(isAlone() ? [] : [{ label: words.inHistory, icon: History, run: () => (leave ? leave(show) : show()) }]),
          { label: text.history.copyHash, icon: Copy, run: () => void copyWithWord(hash) },
        ],
      ],
    };
  };
  return (
    <Theme name={words.behind}>
      <ul>
        {pull ? (
          <Row mark={<GitPullRequest aria-hidden="true" className={sign} />}>
            {words.pull(pull.number)}
            <a href={pull.url} target="_blank" rel="noreferrer" aria-label={words.openPull(pull.number)} className={cover} />
          </Row>
        ) : null}
        {commits.slice(0, showsAll ? undefined : 1).map(({ hash, subject, seq }) => (
          <Row key={hash} mark={<GitCommitHorizontal aria-hidden="true" className={sign} />} menu={menuOf(hash, subject)}>
            <p className="line-clamp-2 wrap-anywhere">{subject}</p>
            <button type="button" aria-label={words.commit(subject)} onClick={() => goTo?.(seq)} className={cover} />
          </Row>
        ))}
        {commits.length > 1 && !showsAll ? (
          <Row mark={null}>
            <button
              type="button"
              onClick={() => setShowsAll(true)}
              className="text-muted-foreground hover:text-foreground pointer-coarse:-my-3.25 pointer-coarse:py-3.25"
            >
              {words.moreCommits(commits.length - 1)}
            </button>
          </Row>
        ) : null}
        {loose > 0 ? (
          <Row mark={<Files aria-hidden="true" className={sign} />}>
            {words.loose(loose)}
            <button type="button" aria-label={words.showFiles} onClick={() => overlay.replace("papers")} className={cover} />
          </Row>
        ) : null}
        {inCopy ? (
          <Row mark={<GitBranch aria-hidden="true" className={sign} />} isAlive={false}>
            <span className="wrap-anywhere">{branch}</span>
          </Row>
        ) : null}
        {worked >= 60 ? (
          <Row mark={<Timer aria-hidden="true" className={sign} />} isAlive={false}>
            <span className={cn("tabular-nums")}>{words.worked(span(worked * 1000))}</span>
          </Row>
        ) : null}
      </ul>
    </Theme>
  );
}

const hasLeft = ({ commits, loose, pull, worked }: Traces) =>
  commits.length > 0 || loose > 0 || pull !== undefined || worked >= 60;
