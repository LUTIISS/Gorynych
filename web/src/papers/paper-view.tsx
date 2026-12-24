import { Copy, Download, FolderSearch, Share, SquareArrowOutUpRight, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { openPaperOnMac } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Sight } from "@/api/types";
import { Button } from "@/components/ui/button";
import { type MenuGroups, MoreButton } from "@/components/ui/menu";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { copyWithWord } from "@/lib/copy";
import { useNow } from "@/lib/hooks";
import { sizeText } from "@/lib/size";
import { ago } from "@/lib/time";
import { inApp } from "@/lib/windows";
import { showNotice } from "@/state/notice";
import { text } from "@/text";
import { choose, type Desk, keepPlace, type OpenPaper, type Place, putAway } from "./desk";
import { KindIcon } from "./kinds";
import { MiddleName } from "./middle-name";
import { Pages } from "./pages";
import { PaperPicture } from "./picture";
import { canShare, savePaper, useShare } from "./share";
import { Coming, NotShown } from "./states";
import { type Seen, useSight } from "./use-sight";
import { Written } from "./written";

interface PaperViewProps {
  chatId: string;
  desk: Desk;
  /** The heading: in a sheet it is also the name of the dialog. */
  title(name: ReactNode): ReactNode;
  onClose(): void;
}

/** One file, with its name, what can be done with it, and the way to the others that are at hand. */
export function PaperView({ chatId, desk, title, onClose }: PaperViewProps) {
  const paper = desk.papers.find(({ path }) => path === desk.active) ?? desk.papers[0]!;
  return (
    <>
      {/* The key begins every file anew, and a place in one is no place in another */}
      <OnePaper key={paper.path} chatId={chatId} paper={paper} title={title} onClose={onClose}>
        {desk.papers.length > 1 ? <Tabs chatId={chatId} desk={desk} /> : null}
      </OnePaper>
    </>
  );
}

interface OnePaperProps extends Omit<PaperViewProps, "desk"> {
  paper: OpenPaper;
  children: ReactNode;
}

function OnePaper({ chatId, paper, title, onClose, children }: OnePaperProps) {
  const { path, name } = paper;
  const seen = useSight(chatId, path);
  const { sight } = seen;
  return (
    <>
      <header data-grip data-head className="shrink-0 border-b pt-(--paper-top,var(--safe-top)) ps-4 pe-1.5">
        <div className="flex min-h-header items-center">
          <div className="min-w-0 flex-1 py-1" title={path}>
            {title(<MiddleName name={name} />)}
            <Facts seen={seen} />
          </div>
          <SaveButton chatId={chatId} path={path} name={name} disabled={!sight} />
          <MoreButton label={text.papers.more(name)} groups={actionsFor(chatId, path, sight)} />
          <Tip label={text.papers.close}>
            <Button variant="ghost" size="icon" aria-label={text.papers.close} onClick={onClose} className="md:[&_svg]:size-4">
              <X />
            </Button>
          </Tip>
        </div>
      </header>
      {children}
      <Body chatId={chatId} paper={paper} seen={seen} />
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
          <span>{sizeText(sight.size)}</span>
          <span className="truncate">{ago(sight.changed, now)}</span>
        </p>
      )}
    </div>
  );
}

function SaveButton({ chatId, path, name, disabled }: { chatId: string; path: string; name: string; disabled: boolean }) {
  const [shares] = useState(canShare);
  const { state, share } = useShare(chatId, path, name);
  const words = text.papers;
  if (!shares) {
    return (
      <Tip label={text.common.save}>
        <Button variant="ghost" size="icon" aria-label={text.common.save} disabled={disabled} onClick={() => savePaper(chatId, path, name)} className="md:[&_svg]:size-4">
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
      className={cn(state === "comes" && "animate-breathe")}
    >
      <Share />
      {state === "ready" ? words.share : null}
      <span role="status" className="sr-only">
        {state === "idle" ? null : label}
      </span>
    </Button>
  );
}

/** Beside saving, which has a button of its own. */
function actionsFor(chatId: string, path: string, sight: Sight | undefined): MenuGroups {
  const words = text.papers;
  const onMac = (show: boolean) => {
    openPaperOnMac(chatId, path, show).catch((error: unknown) => showNotice(words.failed(problemText(error))));
  };
  // Only the app can do it, on the screen of the Mac itself. A program that would run the file is not asked.
  const isRead = sight && !["code", "archive", "folder", "other"].includes(sight.kind);
  return [
    [{ label: words.copyPath, icon: Copy, run: () => void copyWithWord(path) }],
    inApp()
      ? [
          ...(isRead ? [{ label: words.inProgram, icon: SquareArrowOutUpRight, run: () => onMac(false) }] : []),
          { label: words.inFinder, icon: FolderSearch, run: () => onMac(true) },
        ]
      : [],
  ];
}

function Body({ chatId, paper: { path, place, goal }, seen: { sight, why } }: { chatId: string; paper: OpenPaper; seen: Seen }) {
  if (why) return <NotShown why={why} />;
  if (!sight) return <Coming />;
  const save = <SaveInWords chatId={chatId} sight={sight} />;
  if (sight.but) return <NotShown why={sight.but} action={save} />;
  const onPlace = (place: Place) => keepPlace(chatId, path, place);
  if (sight.sizes) {
    const { name, version, sizes } = sight;
    return (
      <Pages
        chatId={chatId}
        path={path}
        name={name}
        version={version}
        sizes={sizes}
        start={place}
        onPlace={onPlace}
      />
    );
  }
  if (sight.picture) return <PaperPicture chatId={chatId} sight={sight} picture={sight.picture} />;
  if (["markdown", "text", "code", "page"].includes(sight.kind) || /\.[ct]sv$/i.test(sight.name)) {
    return <Written chatId={chatId} sight={sight} goal={goal} start={place} onPlace={onPlace} />;
  }
  return <NotShown why="not_drawn" action={save} />;
}

function SaveInWords({ chatId, sight: { path, name } }: { chatId: string; sight: Sight }) {
  if (canShare()) return null;
  return (
    <Button onClick={() => savePaper(chatId, path, name)}>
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
