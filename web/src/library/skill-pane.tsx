import { BookOpen, Copy, Files as FilesIcon, History as HistoryIcon, Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { restoreSkill } from "@/api/calls";
import { problemText } from "@/api/request";
import type { OpenedSkill } from "@/api/types";
import { Failure, Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { type MenuGroups, MoreButton } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { copyWithWord } from "@/lib/copy";
import { useSlow } from "@/lib/use-slow";
import { remove } from "@/library/actions";
import { Clash } from "@/library/clash";
import { isOld, linesOf } from "@/library/desk";
import { Drifted } from "@/library/drifted";
import { Editor } from "@/library/editor";
import { Doings, Files, Programs } from "@/library/facts";
import { partsOf } from "@/library/head";
import { folderOf, History } from "@/library/history";
import { ClashBar, SaveBar } from "@/library/save-bar";
import { desk, draftedPlace, keyOf, putOpened, useDraft, useSkill } from "@/library/shelf";
import { VersionView } from "@/library/version-view";
import { skillAddress, type Where } from "@/library/where";
import { ScreenHeader } from "@/shell/screen";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { isCovered } from "@/state/shortcuts";
import { Markdown } from "@/thread/markdown";
import { text } from "@/text";

interface SkillPaneProps extends Where {
  id: string;
  /** The list is another screen, and not beside it. */
  isAlone: boolean;
  /** There is room for the history beside the text. */
  isBroad: boolean;
  isEditing: boolean;
  onEdit(on: boolean): void;
  /** A copy of it is wanted, under another name. */
  onDuplicate(): void;
}

const column = { gutter: "px-4 md:px-6", width: "max-w-none" };

/** One skill: its text, who knows it and what it was before. */
export function SkillPane({ id, view: wanted, version, isAlone, isBroad, isEditing, onEdit, onDuplicate }: SkillPaneProps) {
  const [, navigate] = useLocation();
  // Which of the copies is shown, when they are apart. One with words that are not saved comes first.
  const [place, setPlace] = useState(() => draftedPlace(id));
  const { opened, isLoading, problem, again } = useSkill(id, place);
  const main = useSkill(id).opened;
  const draft = useDraft(keyOf(id, place));
  const search = window.location.search;
  const go = (to: string) => navigate(`${to}${search}`, { state: { fromList: true } });
  // Beside the text the history needs no screen of its own, for example after an iPad was turned.
  const view = wanted === "history" && isBroad ? "text" : wanted;
  const words = text.library;

  const isLost = place !== undefined && main !== undefined && !main.skill.places.some(({ path }) => path === place);
  useEffect(() => {
    if (!isLost) return;
    desk.move(keyOf(id, place), keyOf(id));
    setPlace(undefined);
  }, [isLost, id, place]);

  const shown = opened ?? main;
  const isClash = opened !== undefined && isOld(draft, opened);
  const [wantsBoth, setWantsBoth] = useState(false);
  // Settled once, the next change of somebody else is told again before anything takes the place of the text.
  useEffect(() => (isClash ? () => setWantsBoth(false) : undefined), [isClash]);
  const save = async () => {
    if (!opened) return;
    if (isClash) return setWantsBoth(true);
    const outcome = await desk.save(keyOf(id, place), opened);
    if (outcome === "changed") setWantsBoth(true);
  };
  useSaveKey(() => void save());

  if (!shown) {
    return (
      <>
        <ScreenHeader title={problem === undefined ? "" : words.missing} back="/skills" isDeep={isAlone} column={column} />
        <div className="scroller min-h-0 flex-1 px-4 pt-5 md:px-6">
          {problem !== undefined && !isLoading ? (
            <Failure title={words.missing} problem={`${problem}. ${words.missingText}`} onRetry={again} />
          ) : (
            <SkeletonRows count={3} className="h-24 rounded-xl" />
          )}
        </div>
      </>
    );
  }

  const { skill, versions } = shown;
  const isHistory = view === "history";
  const isText = view === "text";
  const isComparing = isText && isClash && wantsBoth;
  const canEdit = !skill.gone && isText && !isComparing;
  return (
    <>
      <ScreenHeader
        title={isHistory ? words.history : skill.name}
        back={isText ? "/skills" : skillAddress(id, isHistory || isBroad ? "text" : "history")}
        isDeep={isAlone || (!isText && !isBroad)}
        below={isHistory ? skill.name : <Whereabouts opened={shown} />}
        column={column}
        actions={
          <div className="flex shrink-0 items-center md:-me-2 md:gap-1">
            {isText && !isBroad ? (
              <Button asChild variant="ghost" size="icon" className="sm:[&_svg]:size-4.5">
                <Link
                  href={`${skillAddress(id, "history")}${search}`}
                  state={{ fromList: true }}
                  aria-label={words.historyOf(versions.length)}
                  title={words.historyOf(versions.length)}
                >
                  <HistoryIcon />
                </Link>
              </Button>
            ) : null}
            {canEdit ? (
              <Button
                variant={isEditing ? "ghost" : "secondary"}
                aria-pressed={isEditing}
                onClick={() => onEdit(!isEditing)}
                className="max-sm:w-control max-sm:border-transparent max-sm:bg-transparent max-sm:px-0 max-sm:[&_svg]:size-5"
              >
                {isEditing ? <BookOpen /> : <Pencil />}
                <span className="max-sm:sr-only">{isEditing ? words.views.read : words.views.edit}</span>
              </Button>
            ) : null}
            <SkillMenu opened={shown} onDuplicate={onDuplicate} onGone={() => go("/skills")} />
          </div>
        }
      />
      <div className="flex min-h-0 flex-1">
        {isHistory ? null : (
          <Scrolls key={`${view} ${version ?? ""} ${isComparing}`} className="flex-1">
            <div className="mx-auto max-w-read">
              {view === "version" && version ? (
                <VersionView opened={shown} version={version} isBeside={isBroad} onClose={() => go(skillAddress(id))} />
              ) : isComparing && draft ? (
                <Clash opened={shown} place={place} draft={draft} onBack={() => setWantsBoth(false)} />
              ) : (
                <Text
                  opened={shown}
                  coming={opened ? undefined : <Coming isLoading={isLoading} problem={problem} onRetry={again} />}
                  place={place}
                  onPlace={setPlace}
                  isEditing={isEditing && !skill.gone}
                />
              )}
            </div>
          </Scrolls>
        )}
        {isBroad || isHistory ? (
          <Scrolls className={cn(isBroad ? "w-72 shrink-0 border-s px-2.5 md:px-2.5" : "flex-1 px-1.5")}>
            {isBroad ? (
              <h2 className="flex min-h-9 items-center px-2.5 pb-1 text-small font-medium text-muted-foreground">
                {words.history}
                <span className="ms-auto font-normal tabular-nums">{versions.length}</span>
              </h2>
            ) : null}
            <History opened={shown} shown={version} search={search} />
          </Scrolls>
        ) : null}
      </div>
      {!draft || skill.gone || !isText || isComparing ? null : isClash ? (
        <ClashBar onShow={() => setWantsBoth(true)} />
      ) : (
        <SaveBar opened={shown} place={place} draft={draft} onSave={() => void save()} />
      )}
    </>
  );
}

function Scrolls({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("scroller quiet-scrollbar min-w-0 px-4 pt-4 pb-10 md:px-6 md:pt-5", className)}>{children}</div>;
}

/** Whose it is, and where the main one of its places lies. */
function Whereabouts({ opened: { skill } }: { opened: OpenedSkill }) {
  const project = useData((data) => data.projects.find(({ id }) => id === skill.projectId));
  const [main] = skill.places;
  return (
    <span className="flex gap-3">
      <span className="shrink-0">{project?.name ?? text.library.yours}</span>
      {main ? <span className="truncate font-mono">{folderOf(main.path)}</span> : null}
    </span>
  );
}

function SkillMenu({ opened, onDuplicate, onGone }: { opened: OpenedSkill; onDuplicate(): void; onGone(): void }) {
  const { skill, version } = opened;
  const [main] = skill.places;
  const words = text.library;
  if (!main) return null;
  const groups: MenuGroups = [
    [
      { label: words.duplicate, icon: FilesIcon, run: onDuplicate },
      { label: words.copyPath, icon: Copy, run: () => void copyWithWord(main.path) },
    ],
    [
      {
        label: words.remove,
        icon: Trash2,
        danger: true,
        run: () => {
          onGone();
          void remove(skill, version);
        },
      },
    ],
  ];
  return <MoreButton label={words.actions(skill.name)} groups={groups} />;
}

interface ComingProps {
  isLoading: boolean;
  problem: string | undefined;
  onRetry(): void;
}

/** In place of a copy that is on its way: nothing for a blink, then a sign that it takes time, or why it has not come. */
function Coming({ isLoading, problem, onRetry }: ComingProps) {
  const isSlow = useSlow(isLoading);
  if (problem !== undefined && !isLoading) return <Failure title={text.library.copyFailed} problem={problem} onRetry={onRetry} />;
  return isSlow ? <SkeletonRows count={3} className="h-24 rounded-xl" /> : null;
}

interface TextProps {
  opened: OpenedSkill;
  /** Stands there until the copy that was chosen is here. The text of the main one must not be taken for it. */
  coming: ReactNode | undefined;
  place: string | undefined;
  onPlace(place: string | undefined): void;
  isEditing: boolean;
}

function Text({ opened, coming, place, onPlace, isEditing }: TextProps) {
  const { skill } = opened;
  const draft = useDraft(keyOf(skill.id, place));
  const { description, body } = partsOf(draft?.text ?? linesOf(opened.text));
  return (
    <article className="flex flex-col gap-5">
      {skill.gone ? <Gone opened={opened} isUnsaved={draft !== undefined} /> : null}
      {skill.apart ? <Drifted opened={opened} isComing={coming !== undefined} place={place} onPlace={onPlace} /> : null}
      {coming !== undefined ? (
        coming
      ) : isEditing ? (
        <Editor key={keyOf(skill.id, place)} opened={opened} place={place} />
      ) : (
        <>
          <div className="flex flex-col gap-3">
            <Description ofCommand={skill.command ? skill.name : undefined}>{description}</Description>
            {skill.gone ? null : <Programs opened={opened} />}
            {skill.gone ? null : <Doings skill={skill} />}
            <Files opened={opened} place={place} />
          </div>
          <div className="border-t pt-5">
            <Markdown source={body} />
          </div>
        </>
      )}
    </article>
  );
}

/** With fewer lines than this nothing is left out: the way to the rest of them would take their place. */
const MANY_LINES = 6;

/** Agents take a skill by these words, so some are long. Here the beginning is enough until somebody wants all of it. */
function Description({ ofCommand, children = "" }: { ofCommand: string | undefined; children?: string }) {
  const [open, setOpen] = useState(false);
  const [isLong, setLong] = useState(false);
  const box = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const words = box.current;
    if (!words) return;
    // What is cut off counts as well.
    const count = () => setLong(words.scrollHeight / Number.parseFloat(getComputedStyle(words).lineHeight) > MANY_LINES - 0.5);
    count();
    const size = new ResizeObserver(count);
    size.observe(words);
    return () => size.disconnect();
  }, [children]);
  const words = text.library;
  if (!children) {
    return <p className="text-muted-foreground">{ofCommand ? words.noDescriptionOfCommand(ofCommand) : words.noDescription}</p>;
  }
  return (
    <div>
      <p ref={box} className={cn("text-soft-foreground whitespace-pre-line wrap-anywhere", isLong && !open && "line-clamp-3")}>
        {children}
      </p>
      {isLong ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="-mx-1.5 min-h-7 rounded-md px-1.5 text-small text-muted-foreground hover:text-foreground pointer-coarse:min-h-control"
        >
          {open ? words.less : words.more}
        </button>
      ) : null}
    </div>
  );
}

/** It was deleted, and is here all the same. */
function Gone({ opened: { skill, version }, isUnsaved }: { opened: OpenedSkill; isUnsaved: boolean }) {
  const [busy, setBusy] = useState(false);
  const words = text.library;
  const back = async () => {
    setBusy(true);
    try {
      putOpened(await restoreSkill(skill.id, version));
    } catch (error) {
      showNotice(words.failed(problemText(error)));
    }
    setBusy(false);
  };
  return (
    <div className="rounded-xl border bg-card p-3.5">
      <Message
        title={words.gone}
        action={
          <Button variant="primary" disabled={busy} onClick={back}>
            {words.bringBack}
          </Button>
        }
      >
        {words.goneText} {isUnsaved ? words.goneUnsaved : null}
      </Message>
    </div>
  );
}

/** Command+S saves here, as everywhere. The browser would offer to keep the page as a file. */
function useSaveKey(save: () => void) {
  const latest = useRef(save);
  useLayoutEffect(() => {
    latest.current = save;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "KeyS" || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      if (!event.repeat && !isCovered()) latest.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
}
