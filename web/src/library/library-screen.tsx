import { Download, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Failure, Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { MoreButton } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { date } from "@/lib/time";
import { saveBackup } from "@/library/actions";
import { NewSkillDialog } from "@/library/new-skill";
import { desk, unsavedSkills, useLibrary } from "@/library/shelf";
import { SkillList } from "@/library/skill-list";
import { SkillPane } from "@/library/skill-pane";
import { skillAddress, whereIs } from "@/library/where";
import { ScreenHeader, useKeptScroll } from "@/shell/screen";
import { hideNotice, showNotice } from "@/state/notice";
import { text } from "@/text";

/** The list stands beside a skill from this width of the page on, and the history from that width of the skill on. */
const TWO = 900;
const LIST = 304;
const BROAD = 760;

/** Every skill there is on this Mac: a list of them, one of them with its text, and everything it was before. */
export function LibraryScreen() {
  // The address as it stands there: the router reads names of skills in its own way.
  const [, navigate] = useLocation();
  const where = whereIs(window.location.pathname);
  const [page, width] = useWidth();
  const { skills, keptSince, isLoading, problem, again } = useLibrary();
  // With nothing to choose from the page is one.
  const hasList = width >= TWO && skills?.length !== 0;
  const [editing, setEditing] = useState<string>();
  const overlay = useOverlay();
  const isAdding = overlay.name === "new-skill";
  const add = () => overlay.open("new-skill");
  useWordAboutUnsaved();
  const words = text.library;

  const list = skills ? (
    skills.length > 0 ? (
      <SkillList skills={skills} open={where.id} isBeside={hasList} />
    ) : (
      <Message title={words.empty} action={<AddButton onAdd={add} />}>
        {words.emptyText}
      </Message>
    )
  ) : problem !== undefined && !isLoading ? (
    <Failure title={words.loadFailed} problem={problem} onRetry={again} />
  ) : (
    <SkeletonRows count={8} className="h-17" />
  );
  const header = (
    <ScreenHeader
      title={words.title}
      back={hasList ? undefined : "/settings"}
      column={{ gutter: hasList ? "ps-4 pe-2" : "px-4 md:px-8", width: "max-w-none" }}
      actions={
        <div className="flex shrink-0 max-md:-me-2">
          <Button variant="ghost" size="icon" aria-label={words.add} title={words.add} onClick={add}>
            <Plus />
          </Button>
          <MoreButton
            label={words.actionsOfAll}
            groups={[[{ label: words.backup, icon: Download, run: saveBackup }]]}
          />
        </div>
      }
    />
  );

  return (
    <div ref={page} className="flex min-h-0 flex-1">
      {hasList || where.id === undefined ? (
        <section
          aria-label={words.title}
          className={hasList ? "flex shrink-0 flex-col border-e" : "flex min-w-0 flex-1 flex-col"}
          style={hasList ? { width: LIST } : undefined}
        >
          {header}
          <ListScroller gutter={hasList ? "px-4" : "px-4 md:px-8"} isList={skills !== undefined && skills.length > 0}>
            {list}
          </ListScroller>
        </section>
      ) : null}
      {where.id !== undefined ? (
        <section aria-label={words.one} className="flex min-w-0 flex-1 flex-col">
          <SkillPane
            key={where.id}
            {...where}
            id={where.id}
            isAlone={!hasList}
            isBroad={(hasList ? width - LIST : width) >= BROAD}
            isEditing={editing === where.id}
            onEdit={(on) => setEditing(on ? where.id : undefined)}
            onDuplicate={() => overlay.open("new-skill", where.id)}
          />
        </section>
      ) : hasList ? (
        <section className="flex min-w-0 flex-1 items-center justify-center p-10">
          {skills && skills.length > 0 ? (
            <Nothing count={skills.filter(({ gone }) => !gone).length} since={keptSince} onAdd={add} />
          ) : null}
        </section>
      ) : null}
      <NewSkillDialog
        open={isAdding}
        of={overlay.subject ?? undefined}
        onClose={overlay.close}
        onAdded={(id) => {
          setEditing(id);
          // In the place of the dialog, so that a step back leads to the list and not to a form that is done.
          navigate(skillAddress(id), { replace: true, state: { fromList: true } });
        }}
      />
    </div>
  );
}

/** `isList`: the search stays at its top, and has the room above it by itself. */
function ListScroller({ gutter, isList, children }: { gutter: string; isList: boolean; children: React.ReactNode }) {
  const view = useKeptScroll("/skills");
  return (
    <div ref={view} className={cn("scroller quiet-scrollbar min-h-0 flex-1 pb-10", !isList && "pt-4", gutter)}>
      {children}
    </div>
  );
}

function AddButton({ onAdd }: { onAdd(): void }) {
  return (
    <Button variant="primary" onClick={onAdd}>
      <Plus />
      {text.library.add}
    </Button>
  );
}

/** Beside the list while no skill is open: what this place is, and what concerns all of them. */
function Nothing({ count, since, onAdd }: { count: number; since: string | undefined; onAdd(): void }) {
  const now = useNow();
  const words = text.library;
  return (
    <Message
      title={words.count(count)}
      action={
        <div className="flex flex-wrap gap-2">
          <AddButton onAdd={onAdd} />
          <Button onClick={saveBackup}>
            <Download />
            {words.backup}
          </Button>
        </div>
      }
      className="max-w-dialog"
    >
      {words.choose} {since ? words.since(date(since, now)) : null}
    </Message>
  );
}

/** How wide the page is: the sidebar may be folded, and a window of the app has any size. */
function useWidth() {
  const page = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const box = page.current;
    if (!box) return;
    setWidth(box.clientWidth);
    const size = new ResizeObserver(() => setWidth(box.clientWidth));
    size.observe(box);
    return () => size.disconnect();
  }, []);
  return [page, width] as const;
}

/** Whoever leaves the library with something unsaved hears of it. The words are kept, so nothing is in the way. */
function useWordAboutUnsaved() {
  const [, navigate] = useLocation();
  useEffect(
    () => () => {
      const left = unsavedSkills();
      if (Object.keys(desk.drafts.get()).length === 0 || left.length === 0) return;
      const back = () => {
        hideNotice();
        navigate(skillAddress(left[0]!.id));
      };
      showNotice(text.library.left(left.map(({ name }) => name)), { label: text.library.leftAction, run: back });
    },
    [],
  );
}
