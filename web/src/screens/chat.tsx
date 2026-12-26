import { AppWindow, Archive, SlidersHorizontal, Undo2 } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";
import type { Chat, ChatEvent, Project } from "@/api/types";
import { RepeatButton } from "@/clock/repeat-mark";
import { Broken, CopyDetails } from "@/components/broken";
import { ProviderMark } from "@/components/provider-mark";
import { Failure, Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { KnownButton } from "@/context/known-button";
import { DropPlace } from "@/files/drop-place";
import { placeName, waiting, waitingIds } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { showCombo } from "@/lib/keys";
import { useOverlay } from "@/lib/overlay";
import { inApp, openChatWindow, projectAddress, worktreesAddress } from "@/lib/windows";
import { useMacOf } from "@/macs/everywhere";
import { MacSign } from "@/macs/mac-sign";
import { isElsewhere } from "@/macs/mark";
import { arrange } from "@/overview/arrangement";
import { useStandsOnPhone } from "@/overview/brief";
import { OverviewButton } from "@/overview/button";
import { PapersButton } from "@/papers/of-chat";
import { erasedWhen } from "@/shell/chat-row";
import { Screen, ScreenHeader } from "@/shell/screen";
import { archive, restore, titleOf } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { isOutdated } from "@/state/reduce";
import { comeTo, goFar, leaveFar, leaveHistory, openHistory, reaches, readAnew } from "@/state/history";
import { showNotice } from "@/state/notice";
import type { Place } from "@/state/places";
import { useSession } from "@/state/session";
import { useKeysOf, useShortcut } from "@/state/shortcuts";
import type { Trouble } from "@/state/trouble";
import { useKeptPlace } from "@/thread/asks-by-keys";
import { Composer } from "@/thread/composer";
import { Dock, GUTTER } from "@/thread/dock";
import { FindBar, type Jump } from "@/thread/find-bar";
import { unmarkFound } from "@/thread/find-words";
import { PeopleOfChat } from "@/thread/people";
import { PlainThread } from "@/thread/plain";
import { openAsks } from "@/thread/rounds";
import { type Goal, ThreadView, threadWidth } from "@/thread/thread-view";
import { text } from "@/text";
import { follow } from "@/tree/state";

/** More than that is no word one looks for. */
const LONGEST = 80;

interface ChatScreenProps {
  id: string;
  /** In a window of its own. There is nothing else in it, so nothing leads to other places. */
  alone?: boolean;
}

export function ChatScreen({ id, alone = false }: ChatScreenProps) {
  const chat = useData((data) => data.chats.find((other) => other.id === id));
  const ready = useData((data) => data.ready);
  const mac = useMacOf(id);
  const back = alone ? undefined : "/";

  if (!chat && ready) {
    // Only a window that a page has opened may be closed by a page. The app has a way of its own.
    const canClose = alone && window.opener !== null;
    const toChats = (
      <Button asChild>
        <Link href="/">{text.chat.toChats}</Link>
      </Button>
    );
    return (
      <Screen title={text.chat.missing} back={back}>
        <Message
          title={text.chat.missing}
          action={
            canClose ? <Button onClick={() => window.close()}>{text.windows.close}</Button> : inApp() && alone ? null : toChats
          }
        >
          {mac?.state === "strange" ? <span className="wrap-anywhere">{text.macs.strangeLine(mac.name)}</span> : text.chat.missingText}
        </Message>
      </Screen>
    );
  }
  if (!chat) {
    return (
      <>
        <ScreenHeader title="" back={back} />
        <ThreadSkeleton />
      </>
    );
  }
  // The key gives every chat a composer and a reading place of its own.
  return (
    <PeopleOfChat key={chat.id} chat={chat}>
      <OpenChat chat={chat} alone={alone} />
    </PeopleOfChat>
  );
}

/** The message to open the chat at, from the address. */
function useGoal(): Goal | undefined {
  const [params] = useSearchParams();
  const seq = Number(params.get("at") ?? Number.NaN);
  const jump = useHistoryState<{ jump?: Jump } | null>()?.jump;
  const { words = "", time, stays } = jump ?? {};
  return useMemo(() => (Number.isInteger(seq) ? { seq, words, stays } : undefined), [seq, words, time, stays]);
}

/** The bar for finding words in the chat, and how often the keys for it were pressed. */
function useFinding(chatId: string) {
  const [path, navigate] = useLocation();
  const [finding, setFinding] = useState<{ begins: string; turn: number }>();
  useShortcut("find", () => {
    // Whoever has selected a word in the chat looks for that one.
    const selected = document.getSelection()?.toString().trim() ?? "";
    const begins = selected.length <= LONGEST && !selected.includes("\n") ? selected : "";
    setFinding((before) => ({ begins: before?.begins ?? begins, turn: (before?.turn ?? 0) + 1 }));
  });
  if (!finding) return null;
  const close = () => {
    setFinding(undefined);
    unmarkFound();
    // One stays where one was led to, and is not led there again.
    navigate(path, { replace: true, state: { ...window.history.state, jump: undefined } });
    document.querySelector<HTMLElement>("textarea[name=message]")?.focus({ preventScroll: true });
  };
  return <FindBar chatId={chatId} {...finding} onClose={close} />;
}

function OpenChat({ chat, alone }: { chat: Chat; alone: boolean }) {
  const history = useData((data) => data.history[chat.id]);
  const lost = useSession((session) => session.lost);
  const missing = history === undefined;
  const failed = history?.status === "failed" && !history.loaded;

  // Also runs when the storage on the Mac was replaced and the page has forgotten what it held.
  useEffect(() => {
    if (missing) void openHistory(chat.id);
  }, [chat.id, missing]);
  useEffect(() => {
    comeTo(chat.id);
    return () => leaveHistory(chat.id);
  }, [chat.id]);
  useEffect(() => {
    // The files of another Mac are not gone through here.
    if (!isElsewhere(chat.projectId)) follow({ projectId: chat.projectId, at: chat.folder });
  }, [chat.projectId, chat.folder]);

  // The connection is back, or the Mac on which this chat lives: what could not be loaded without it can be now.
  const itsMac = useMacOf(chat.id)?.state;
  useEffect(() => {
    if (failed && !lost) void openHistory(chat.id);
    // Only when the connection changes: a refusal from the Mac must not turn into a loop.
  }, [lost, itsMac]);

  // The person has gone back in the chat, maybe on another device. It is read again as often as that happens.
  const isOld = useData((data) => isOutdated(data, chat.id)) && history?.loaded === true;
  useEffect(() => {
    if (isOld && !lost) void readAnew(chat.id);
  }, [chat.id, chat.turned, isOld, lost]);

  const wanted = useGoal();
  // Whoever was led to a message and has left it is not led there again when the chat is drawn anew, after a long break.
  const [left, setLeft] = useState<Goal>();
  const goal = wanted !== left ? wanted : undefined;
  /** Where one was led to in the chat as it stands on the screen. From there one reads as one likes, until another message is wanted. */
  const [reached, setReached] = useState<Goal | Place | "end">();
  const kept = useKeptPlace(chat);
  const wish = goal && goal !== reached ? goal : reached ? undefined : kept;
  const isLoaded = history?.loaded === true;
  const tooFar = isLoaded && wish !== undefined && !reaches(history, wish.seq);
  if (isLoaded && !tooFar && (wish || !reached)) setReached(wish ?? "end");
  const far = history?.far;
  const isAsked = far !== undefined && far.around === wish?.seq && far.events.length === 0;
  const stuck = tooFar && (history.status === "failed" || (isAsked && far.status === "failed"));
  useEffect(() => {
    if (tooFar && history.status === "idle" && !isAsked) void goFar(chat.id, wish.seq);
  }, [chat.id, tooFar, wish?.seq, history?.status, isAsked]);

  // What stands around that message is here. If it is not among that, there is nothing to go to.
  const arrived = goal !== undefined && isLoaded && !tooFar;
  const has = (events: ChatEvent[] = []) => arrived && events.some(({ seq }) => seq === goal.seq);
  const isInFar = has(far?.events);
  const isThere = isInFar || has(history?.events);
  useEffect(() => {
    if (arrived && !isThere) showNotice(text.chat.placeGone);
    // Once for every wish, not every time the chat goes on.
  }, [goal, arrived]);
  // What is wanted now stands at the end of the chat, and the page still shows a passage far above it.
  const isBehind = arrived && far !== undefined && !isInFar;
  useLayoutEffect(() => {
    if (isBehind) leaveFar(chat.id);
  }, [chat.id, isBehind]);

  useShortcut("archive", chat.deletedAt || isElsewhere(chat.id) ? undefined : () => void archive(chat, !chat.archived));

  const findBar = useFinding(chat.id);

  return (
    <DropPlace>
      <Broken where="head" instead={() => <ScreenHeader title={titleOf(chat)} back={alone ? undefined : "/"} />}>
        <ChatHeader chat={chat} alone={alone} asks={history?.loaded ? openAsks(history.events, waitingIds(chat)).length : undefined} />
      </Broken>
      {findBar}
      {failed || stuck ? (
        <div className="scroller min-h-0 flex-1 px-5 md:px-10">
          <Failure
            title={text.chat.loadFailed}
            onRetry={() => void (stuck ? goFar(chat.id, wish!.seq) : openHistory(chat.id))}
            className={cn("mx-auto pt-8", threadWidth(chat))}
          />
        </div>
      ) : history?.loaded && !tooFar ? (
        <Broken
          where="thread"
          instead={(trouble, again) => <PlainThread chat={chat} history={history} trouble={trouble} onAgain={again} />}
        >
          <ThreadView
            chat={chat}
            history={history}
            goal={isThere && !isBehind ? goal : undefined}
            onGone={() => {
              setLeft(wanted);
              setReached(undefined);
            }}
          />
        </Broken>
      ) : (
        <ThreadSkeleton
          className={threadWidth(chat)}
          lanes={chat.members.length}
          words={tooFar ? text.chat.lookingFor : undefined}
        />
      )}
      {chat.deletedAt ? (
        <InTrash chat={chat} />
      ) : (
        <Broken where="composer" instead={(trouble, again) => <BrokenField trouble={trouble} onAgain={again} />}>
          <Composer />
        </Broken>
      )}
    </DropPlace>
  );
}

/** What was begun is kept on the Mac, so the field has it again. */
function BrokenField({ trouble, onAgain }: { trouble: Trouble; onAgain(): void }) {
  return (
    <Dock>
      <div role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-2 ps-3.5 md:ps-4">
        <p className="min-w-0 flex-1 basis-popup py-1">{text.page.fieldBroken}</p>
        <CopyDetails trouble={trouble} />
        <Button variant="primary" onClick={onAgain}>
          {text.common.retry}
        </Button>
      </div>
    </Dock>
  );
}

/** Stands where the composer was: nobody answers in a chat that has been thrown out. */
function InTrash({ chat }: { chat: Chat }) {
  const now = useNow();
  return (
    <Dock>
      <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-card p-2 ps-3.5 md:ps-4">
        <p className="min-w-0 flex-1 basis-popup py-1 text-small text-soft-foreground">
          {text.chat.inTrash(erasedWhen(chat, now))}
        </p>
        <Button variant="primary" onClick={() => void restore(chat)}>
          <Undo2 />
          {text.actions.restore}
        </Button>
      </div>
    </Dock>
  );
}

/** The working copy, when it is not the folder of the project: it is named after its branch (docs/api.md). */
const copyOf = ({ folder }: Chat, project: Project | undefined) =>
  folder && folder !== project?.path ? text.trees.inCopy(folder.split("/").at(-1)!) : undefined;

/** Leads to another page from the line under the title. For a finger it is higher than what is seen. */
const quietLink = "rounded-sm hover:text-foreground hover:underline pointer-coarse:-mx-2 pointer-coarse:px-2 pointer-coarse:py-3.25";

function ChatHeader({ chat, alone, asks }: { chat: Chat; alone: boolean; asks: number | undefined }) {
  const project = useData((data) => data.projects.find(({ id }) => id === chat.projectId));
  const mac = useMacOf(chat.id);
  const overlay = useOverlay();
  const keysOf = useKeysOf();
  const stands = useStandsOnPhone(chat);
  const copy = copyOf(chat, project);
  return (
    <ScreenHeader
      title={titleOf(chat)}
      back={alone ? undefined : "/"}
      // Until the chat is loaded, those who wait are all that is known.
      asksHere={asks || waiting(chat).length}
      column={{ gutter: GUTTER, width: threadWidth(chat), inset: alone ? "ps-3.5 md:ps-4" : "md:ps-4" }}
      mark={<RepeatButton chatId={chat.id} />}
      below={
        <span className="flex">
          {chat.archived ? <InArchive chat={chat} /> : null}
          {stands && !chat.archived ? (
            <WhereItStands line={stands} />
          ) : (
            <span className="truncate">
              {project && !alone ? (
                <Link href={projectAddress(project.id)} title={text.projects.pageOf(project.name)} className={quietLink}>
                  {project.name}
                </Link>
              ) : (
                <span title={chat.place}>
                  {project?.name ?? mac?.projects.find(({ id }) => id === chat.projectId)?.name ?? placeName(chat, []) ?? text.chats.noProject}
                </span>
              )}
              {copy ? ", " : null}
              {copy && project && !alone ? (
                <Link href={worktreesAddress(project.id)} title={text.tree.allCopies} className={quietLink}>
                  {copy}
                </Link>
              ) : (
                copy
              )}
            </span>
          )}
          {project ? <KnownButton project={project} /> : null}
          {mac ? <MacSign mac={mac} className="ms-2" /> : null}
        </span>
      }
      actions={
        <div className="flex shrink-0 md:-me-3">
          {alone ? null : (
            <HeaderButton
              label={text.windows.open}
              keys={inApp() ? showCombo(keysOf("own-window")) : undefined}
              onClick={() => openChatWindow(chat.id)}
              className="max-md:hidden"
            >
              <AppWindow />
            </HeaderButton>
          )}
          {/* Who is in it is decided on its own Mac */}
          {chat.deletedAt || mac ? null : (
            <HeaderButton label={text.chat.settings} onClick={() => overlay.open("settings")}>
              <span className="flex items-center gap-1 max-md:hidden">
                {chat.members.map((member) => (
                  <ProviderMark key={member.id} provider={member.provider} />
                ))}
              </span>
              <SlidersHorizontal className="max-md:size-5" />
            </HeaderButton>
          )}
          <PapersButton chatId={chat.id} />
          {mac ? null : <OverviewButton />}
        </div>
      }
    />
  );
}

/** Nothing in it says that it lies there, and it would be looked for among the others. */
function InArchive({ chat }: { chat: Chat }) {
  return (
    <span className="me-3 flex shrink-0 items-center gap-1.5">
      <Archive aria-hidden="true" className="size-3.5" />
      {text.chat.inArchive}
      <button
        type="button"
        onClick={() => void archive(chat, false)}
        className="rounded-sm font-medium text-primary-text hover:underline pointer-coarse:-my-3.25 pointer-coarse:px-1.5 pointer-coarse:py-3.25"
      >
        {text.chat.outOfArchive}
      </button>
    </span>
  );
}

/** Whoever comes back to one of many chats on a phone asks first where it stands. A press shows the rest. */
function WhereItStands({ line }: { line: string }) {
  const overlay = useOverlay();
  return (
    <button
      type="button"
      aria-label={text.overview.chat.open(line)}
      onClick={() => {
        arrange({ face: "chat" });
        overlay.open("overview");
      }}
      className="-ms-2 min-w-0 truncate rounded-sm ps-2 text-start pointer-coarse:-my-3.25 pointer-coarse:py-3.25"
    >
      {line}
    </button>
  );
}

interface HeaderButtonProps {
  label: string;
  keys?: string;
  onClick(): void;
  className?: string;
  children: ReactNode;
}

function HeaderButton({ label, keys, onClick, className, children }: HeaderButtonProps) {
  return (
    <Tip label={label} keys={keys}>
      <Button variant="ghost" onClick={onClick} aria-label={label} className={cn("px-3", className)}>
        {children}
      </Button>
    </Tip>
  );
}

interface ThreadSkeletonProps {
  className?: string;
  lanes?: number;
  /** When it takes longer than usual, and there is a reason to tell. */
  words?: string;
}

/** Has the shape of a round, so the text comes in without moving the page around. */
function ThreadSkeleton({ className = "max-w-read", lanes = 1, words }: ThreadSkeletonProps) {
  return (
    <div role="status" aria-label={words ?? text.common.loading} className={cn("min-h-0 flex-1 overflow-hidden", GUTTER)}>
      <div className={cn("mx-auto flex w-full flex-col gap-2 pt-3 md:pt-6", className)}>
        {words ? <p className="px-3.5 pb-2 text-small text-muted-foreground md:px-4">{words}</p> : null}
        <div className="skeleton h-12 rounded-xl" />
        <div className="lanes gap-2 md:gap-3">
          {Array.from({ length: Math.max(1, lanes) }, (_, lane) => (
            <div key={lane} className="flex flex-col gap-3 px-3.5 py-3 md:px-4">
              <div className="skeleton h-4 w-1/3" />
              <div className="skeleton h-4" />
              <div className="skeleton h-4" />
              <div className="skeleton h-4 w-2/3" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
