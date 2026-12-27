import { AppWindow, Copy, Download, FolderSearch, FolderTree, Share, SquareArrowOutUpRight, X } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { openPaperOnMac } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Sight } from "@/api/types";
import { Button } from "@/components/ui/button";
import { type MenuGroups, MoreButton } from "@/components/ui/menu";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { copyWithWord } from "@/lib/copy";
import { TOUCH, useNow } from "@/lib/hooks";
import { sizeText } from "@/lib/size";
import { ago } from "@/lib/time";
import { inApp, isAlone, isPaperAlone, openPaperWindow } from "@/lib/windows";
import { isElsewhere } from "@/macs/mark";
import { data } from "@/state/data";
import { showNotice } from "@/state/notice";
import { text } from "@/text";
import { lyingAt, showInTree } from "@/tree/show";
import { Contents } from "./contents";
import { choose, type Desk, keepPlace, type OpenPaper, paperAt, type Place, putAway } from "./desk";
import { isLookedAt, useRow, WayContext } from "./folder-row";
import { type About, RemarkContext } from "./foot";
import { KindIcon } from "./kinds";
import { useArrows } from "./leaf";
import { MiddleName } from "./middle-name";
import { Pages } from "./pages";
import { PaperPicture } from "./picture";
import { Playing } from "./playing";
import { canShare, savePaper, useShare } from "./share";
import { Coming, NotShown, waitFor } from "./states";
import { TableView } from "./table";
import { useLeafTo } from "./use-open";
import { type Seen, useSight } from "./use-sight";
import { WebPage } from "./web-page";
import { projectIn } from "./whose";
import { Written } from "./written";

interface PaperViewProps {
  chatId: string;
  desk: Desk;
  /** The heading: in a sheet it is also the name of the dialog. */
  title(name: ReactNode): ReactNode;
  /** A window of its own has a way to be closed already. */
  onClose?(): void;
  /** Takes words about the file to the chat, and to whoever has made it. Without it there is nobody to say something to. */
  onSay?(words: string, to?: string): void;
}

/** One file, with its name, what can be done with it, and the way to the others that are at hand. */
export function PaperView({ chatId, desk, ...around }: PaperViewProps) {
  const paper = desk.papers.find(({ path }) => path === desk.active) ?? desk.papers[0]!;
  return (
    <>
      {/* The key begins every file anew, and a place in one is no place in another */}
      <OnePaper key={paper.path} chatId={chatId} paper={paper} {...around}>
        {desk.papers.length > 1 ? <Tabs chatId={chatId} desk={desk} /> : null}
      </OnePaper>
    </>
  );
}

interface OnePaperProps extends Omit<PaperViewProps, "desk"> {
  paper: OpenPaper;
  children: ReactNode;
}

function OnePaper({ chatId, paper, title, onClose, onSay, children }: OnePaperProps) {
  const { path, name, kind, whose = chatId, fromFolder = false } = paper;
  const seen = useSight(whose, path);
  const { sight } = seen;
  const row = useRow(whose, path, fromFolder || isLookedAt(sight?.kind ?? kind));
  const leafTo = useLeafTo(chatId);
  const way = useMemo(() => {
    if (!row) return undefined;
    const go = (by: 1 | -1) => {
      const to = by === 1 ? row.next : row.previous;
      if (to) leafTo(to);
    };
    return { ...row, go };
  }, [row, leafTo]);
  const head = useRef<HTMLElement>(null);
  const isStill = sight ? sight.but !== undefined || (sight.picture !== undefined && !sight.sizes) : kind === "picture";
  useArrows(isStill ? way : undefined, head);
  const [, navigate] = useLocation();
  const by = sight?.by ?? paper.by;
  // The person goes on right behind it.
  const say = useMemo(() => onSay && ((about: About) => onSay(`${text.papers.about(name, about)} `, by)), [onSay, name, by]);
  return (
    <>
      <header ref={head} data-grip data-head className="shrink-0 border-b pt-(--paper-top,var(--safe-top)) ps-4 pe-1.5">
        <div className="flex min-h-header items-center">
          <div className="min-w-0 flex-1 py-1" title={path}>
            {title(<MiddleName name={name} />)}
            <Facts seen={seen} />
          </div>
          <SaveButton whose={whose} path={path} name={name} sight={sight} />
          <MoreButton label={text.papers.more(name)} groups={actionsFor(chatId, whose, path, sight, navigate)} />
          {onClose ? (
            <Tip label={text.papers.close}>
              <Button variant="ghost" size="icon" aria-label={text.papers.close} onClick={onClose} className="md:[&_svg]:size-4">
                <X />
              </Button>
            </Tip>
          ) : null}
        </div>
      </header>
      {children}
      <WayContext value={way ?? null}>
        <RemarkContext value={say ?? null}>
          <Body chatId={chatId} paper={paper} seen={seen} />
        </RemarkContext>
      </WayContext>
    </>
  );
}

/** For so long after an agent has written it anew. */
const NEWS = 12_000;

function Facts({ seen: { sight, renewedAt } }: { seen: Seen }) {
  const now = useNow();
  const [isNew, setNew] = useState(false);
  useEffect(() => {
    if (renewedAt === undefined) return;
    setNew(true);
    const timer = setTimeout(() => setNew(false), NEWS);
    return () => clearTimeout(timer);
  }, [renewedAt]);
  return (
    <div className="min-h-(--type-small-line) text-small text-muted-foreground tabular-nums">
      <p role="status" className="flex items-center gap-1.5 empty:hidden">
        {isNew ? (
          <>
            <span className="size-1.5 shrink-0 rounded-full bg-success" />
            <span className="truncate">{text.papers.renewed}</span>
          </>
        ) : null}
      </p>
      {isNew || !sight ? null : (
        <p className="flex gap-2.5 overflow-hidden whitespace-nowrap">
          <span>{text.papers.kinds[sight.kind]}</span>
          {sight.kind === "folder" ? null : <span>{sizeText(sight.size)}</span>}
          <span className="truncate">{ago(sight.changed, now)}</span>
        </p>
      )}
    </div>
  );
}

function SaveButton({ whose, path, name, sight }: { whose: string; path: string; name: string; sight: Sight | undefined }) {
  const [shares] = useState(canShare);
  const { state, part, share } = useShare(whose, path, name, sight);
  const words = text.papers;
  const disabled = !sight;
  if (!shares) {
    return (
      <Tip label={text.common.save}>
        <Button variant="ghost" size="icon" aria-label={text.common.save} disabled={disabled} onClick={() => savePaper(whose, path, name)} className="md:[&_svg]:size-4">
          <Download />
        </Button>
      </Tip>
    );
  }
  const label = { idle: words.share, comes: words.sharing, ready: words.shareNow }[state];
  return (
    <Button
      variant={state === "ready" ? "primary" : "ghost"}
      size={state === "ready" ? "compact" : "icon"}
      aria-label={label}
      disabled={disabled}
      onClick={() => void share()}
    >
      {/* Over a weak line that takes a while, and a sign that only fades looks as if it could not be pressed */}
      {state === "comes" ? <span className="text-small text-foreground tabular-nums">{words.part(part)}</span> : <Share />}
      {state === "ready" ? words.share : null}
      <span role="status" className="sr-only">
        {state === "idle" ? null : label}
      </span>
    </Button>
  );
}

/** Beside saving, which has a button of its own. */
function actionsFor(chatId: string, whose: string, path: string, sight: Sight | undefined, navigate: (to: string) => void): MenuGroups {
  const words = text.papers;
  const { projects, chats } = data.get();
  // A window of its own has no list of files.
  const lying = isAlone() ? undefined : lyingAt(path, projects, chats.find(({ id }) => id === chatId));
  const onMac = (show: boolean) => {
    openPaperOnMac(whose, path, show).catch((error: unknown) => showNotice(words.failed(problemText(error))));
  };
  // Only the app can do it, on the screen of the Mac itself. A program that would run the file is not asked.
  const isRead = sight && !["code", "archive", "folder", "other"].includes(sight.kind);
  // On a touch screen there are no windows. What moves there leaves its place beside the chat, and stays the matter of that chat.
  const canMove = whose === chatId && projectIn(whose) === undefined && !isPaperAlone() && !matchMedia(TOUCH).matches;
  const move = () => {
    openPaperWindow(chatId, path, paperAt(chatId, path)?.place?.chosen);
    putAway(chatId, path);
  };
  return [
    [
      ...(lying ? [{ label: words.inTree, icon: FolderTree, run: () => showInTree(lying, chatId, navigate) }] : []),
      { label: words.copyPath, icon: Copy, run: () => void copyWithWord(path) },
      ...(canMove ? [{ label: text.windows.open, icon: AppWindow, run: move }] : []),
    ],
    // On the screen of another Mac nobody would see it.
    inApp() && !isElsewhere(chatId)
      ? [
          ...(isRead ? [{ label: words.inProgram, icon: SquareArrowOutUpRight, run: () => onMac(false) }] : []),
          { label: words.inFinder, icon: FolderSearch, run: () => onMac(true) },
        ]
      : [],
  ];
}

function Body({ chatId, paper: { path, kind, place, goal, whose = chatId }, seen: { sight, why } }: { chatId: string; paper: OpenPaper; seen: Seen }) {
  if (why) return <NotShown why={why} />;
  if (!sight) return <Coming words={waitFor(kind)} />;
  const save = <SaveInWords whose={whose} sight={sight} />;
  if (sight.but) return <NotShown why={sight.but} action={save} />;
  const onPlace = (place: Place) => keepPlace(chatId, path, place);
  if (sight.sizes) {
    const { name, version, sizes } = sight;
    return (
      <Pages
        chatId={whose}
        path={path}
        name={name}
        version={version}
        sizes={sizes}
        start={place}
        onPlace={onPlace}
        note={noteOf(sight)}
      />
    );
  }
  if (sight.picture) return <PaperPicture chatId={whose} sight={sight} picture={sight.picture} note={noteOf(sight)} />;
  const reading = { start: place, onPlace };
  switch (sight.kind) {
    case "markdown":
    case "text":
    case "code":
      return <Written chatId={whose} sight={sight} goal={goal} {...reading} />;
    case "page":
      return <WebPage chatId={whose} sight={sight} goal={goal} {...reading} />;
    case "table":
      return <TableView chatId={whose} sight={sight} {...reading} />;
    case "sound":
    case "film":
      return <Playing chatId={whose} sight={sight} save={save} />;
    case "archive":
    case "folder":
      return <Contents chatId={chatId} whose={whose} sight={sight} {...reading} />;
  }
  return <NotShown why="not_drawn" action={save} />;
}

/** What was drawn without the program that has made it may look a little different there. */
function noteOf({ kind, onlyFirst }: Sight): string | undefined {
  if (onlyFirst) return text.papers.onlyFirst;
  return kind === "document" || kind === "slides" ? text.papers.drawnHere[kind] : undefined;
}

function SaveInWords({ whose, sight: { path, name } }: { whose: string; sight: Sight }) {
  if (canShare()) return null;
  return (
    <Button onClick={() => savePaper(whose, path, name)}>
      <Download />
      {text.common.save}
    </Button>
  );
}

/** The files at hand. One that is not needed any more is put away with its cross. */
function Tabs({ chatId, desk: { papers, active } }: { chatId: string; desk: Desk }) {
  return (
    <ul aria-label={text.papers.tabs} className="no-scrollbar fade-aside flex shrink-0 gap-1 overflow-x-auto overscroll-x-contain border-b px-2 py-1.5">
      {papers.map(({ path, name, kind }) => {
        const isActive = path === active;
        return (
          <li
            key={path}
            className={cn("flex max-w-48 shrink-0 items-center rounded-md", isActive ? "bg-selected shadow-soft" : "hover:bg-hover")}
          >
            <button
              type="button"
              aria-current={isActive || undefined}
              title={path}
              ref={isActive ? showWhole : undefined}
              onClick={() => choose(chatId, path)}
              className={cn("flex h-row min-w-0 flex-1 items-center gap-1.5 rounded-md ps-2 text-small", isActive ? "font-medium" : "text-soft-foreground")}
            >
              <KindIcon kind={kind} className="size-3.5 shrink-0 text-muted-foreground" />
              <MiddleName name={name} />
            </button>
            <button
              type="button"
              aria-label={text.papers.closeOne(name)}
              title={text.papers.closeOne(name)}
              onClick={() => putAway(chatId, path)}
              className="flex size-row shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const showWhole = (tab: HTMLButtonElement | null) => tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
