import { Files, GitBranch, GitCommitHorizontal, GitPullRequest, Hourglass, Timer } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import type { Chat, Traces } from "@/api/types";
import { Button } from "@/components/ui/button";
import { waiting, waitingIds } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { useOverlay } from "@/lib/overlay";
import { span } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { chatAddress, isAlone } from "@/lib/windows";
import { Coming } from "@/overview/at-hand";
import { briefs, lookAgain, useBrief, useFreshBrief, useTraces, write } from "@/overview/brief";
import { type Say, SheetContext, useSheet } from "@/overview/context";
import { ABOUT } from "@/overview/edits";
import { ItemList } from "@/overview/items";
import { LineField } from "@/overview/line-field";
import { asOneLine, shownLine } from "@/overview/lines";
import { cover, Row } from "@/overview/row";
import { FirstTime, NotLoaded, NotWritten } from "@/overview/states";
import { peopleOf } from "@/shell/chat-row";
import { useData } from "@/state/data";
import { openAsks } from "@/thread/rounds";
import { text } from "@/text";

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
 * What a chat is about and where it stands, in the order in which somebody asks who comes back after hours: does it want
 * something from me, what was it about, where are we, what is left. Then how it came to that.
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
  const words = text.overview;
  const isThere = brief?.at !== undefined;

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
      {isThere ? (
        <div className="flex flex-col gap-1 px-4 py-3">
          <About about={brief.about} problem={unsaved[ABOUT]} />
          {brief.stands ? <p className="font-medium text-pretty wrap-anywhere">{shownLine(brief.stands)}</p> : null}
        </div>
      ) : null}
      {isThere || brief?.left.length ? (
        <Theme name={words.lists.left}>
          <ItemList list="left" items={brief.left} unsaved={unsaved} />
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
      <Behind chat={chat} />
    </SheetContext>
  );
}

/** One theme with its name over it. */
function Theme({ name, children }: { name: string; children: ReactNode }) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="border-t px-4 py-2">
      <h3 id={heading} className="pt-1.5 pb-1 ps-6 text-small font-medium text-muted-foreground">
        {name}
      </h3>
      <div className="pb-1.5">{children}</div>
    </section>
  );
}

/** What an agent has asked and nobody has answered. It comes before everything else, and a press leads there. */
function Waits({ chat }: { chat: Chat }) {
  const { goTo } = useSheet();
  const events = useData((data) => data.history[chat.id]?.events);
  const ids = waitingIds(chat);
  if (ids.size === 0) return null;
  const asks = openAsks(events ?? [], ids);
  const words = text.overview.chat;
  return (
    <section aria-label={words.waits} className="border-b bg-warning-tint px-4 py-2">
      <ul>
        {asks.length === 0 ? (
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
      <p className="text-small text-soft-foreground text-pretty wrap-anywhere">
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

/** What the Mac has counted: files, commits, a pull request, time. No model has a word in it. */
function Behind({ chat }: { chat: Chat }) {
  const traces = useTraces(chat);
  const { goTo } = useSheet();
  const overlay = useOverlay();
  const [showsAll, setShowsAll] = useState(false);
  const words = text.overview.chat;
  if (!traces || !hasLeft(traces)) return null;
  const { commits, loose, pull, branch, worked } = traces;
  // The branch is only worth a word where it says something: in a working copy of its own.
  const inCopy = chat.folder !== undefined && branch !== undefined;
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
          <Row key={hash} mark={<GitCommitHorizontal aria-hidden="true" className={sign} />}>
            <p className="line-clamp-2 wrap-anywhere">{subject}</p>
            <button type="button" aria-label={words.commit(subject)} onClick={() => goTo?.(seq)} className={cover} />
          </Row>
        ))}
        {commits.length > 1 && !showsAll ? (
          <Row mark={null}>
            <button type="button" onClick={() => setShowsAll(true)} className="text-muted-foreground hover:text-foreground">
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
