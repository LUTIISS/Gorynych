import { CornerLeftUp } from "lucide-react";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useFocusReturn } from "@/components/ui/dialog";
import { isAtBeginning, usePullDown } from "@/components/ui/pull-down";
import { FOR_COPIES } from "@/copies/copies";
import { SearchField } from "@/components/ui/search-field";
import { ALL } from "@/context/context";
import { dropped } from "@/context/dropped";
import { TOUCH, useMedia, WIDE } from "@/lib/hooks";
import { useSlow } from "@/lib/use-slow";
import { useData } from "@/state/data";
import { oneOf, setSettings, useSetting } from "@/state/settings";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { Columns } from "./columns";
import { columnsCursor, listCursor, treeCursor } from "./cursor";
import { Footer } from "./footer";
import { FoundList } from "./found";
import { createKeys } from "./keys";
import { List, OpenFolder } from "./list";
import { NarrowHead, Panel, WideHead } from "./panel";
import { PathField } from "./path-field";
import { parentOf, underHome, wayTo } from "./paths";
import { PlaceBar } from "./place-bar";
import { placesOf } from "./places";
import { nameIn, treeRows } from "./rows";
import { SearchState } from "./search-state";
import { Tree } from "./tree";
import { useChoose } from "./use-choose";
import { useSearch } from "./use-search";
import { useWalk } from "./use-walk";
import { type View, ViewSwitch, views } from "./view-switch";

interface FolderBrowserProps {
  /** The project that gets a folder with context, `ALL` of them, or the copies. Without it the folder becomes a project. */
  contextOf?: string;
  onClose(): void;
}

/** Everything about choosing a folder. All the views show one walk, so whoever changes the view stays where they are. */
export function FolderBrowser({ contextOf, onClose }: FolderBrowserProps) {
  const returnFocus = useFocusReturn();
  const wide = useMedia(WIDE);
  const touch = useMedia(TOUCH);
  const usual = useSetting("folderView", oneOf(views, "columns"));
  // A phone has room for one folder at a time.
  const view = wide ? usual : "list";

  const walk = useWalk();
  const { home, place, levels, unfolded, opened, going, ahead, refusal, failure } = useStore(walk.state, (state) => state);
  const projects = useData((data) => data.projects);
  // Before that nobody knows which view the person wants, and one would change into another before their eyes.
  const ready = useData((data) => data.ready);

  const search = useSearch();
  // Somebody has let go of a folder with this name, and there are several of them.
  useEffect(() => {
    const name = dropped.get();
    dropped.set("");
    if (name) search.type(name);
  }, []);
  /** On a phone the search takes the place of everything else as soon as it is touched. */
  const [finding, setFinding] = useState(false);
  /** A path that is being written. Until Enter it leads nowhere. */
  const [typed, setTyped] = useState<string>();
  /** In the list: the row that the keyboard has come to. */
  const [pointed, setPointed] = useState<string>();
  /** Whoever goes into a folder and takes it before the Mac has answered means that folder, and not the one before it. */
  const here = going ? ahead : place;
  /** The one that the button below names and that Enter takes. */
  const choice = search.isOn ? search.hit?.path : view === "list" ? (pointed ?? here) : here;
  const [isForAll, setForAll] = useState(false);
  const isOfOne = contextOf !== undefined && contextOf !== ALL && contextOf !== FOR_COPIES;
  const { isListed, says, choose, chooseInMac, busy, inMac, problem } = useChoose(choice, onClose, isForAll ? ALL : contextOf);

  const content = useRef<HTMLDivElement>(null);
  usePullDown(content, isAtBeginning, onClose);
  const pathField = useRef<HTMLInputElement>(null);
  const scrolls = useRef(new Map<string, number>());
  const [keys] = useState(createKeys);
  const isSlowToBegin = useSlow((home === undefined || !ready) && failure === undefined);
  const isSlowToGo = useSlow(going);
  const places = useMemo(
    () => (home === undefined ? [] : placesOf(home, levels[home]?.folders ?? [], projects)),
    [home, levels, projects],
  );

  // The focus follows the keyboard to the chosen row, as soon as that is drawn.
  const [follow, setFollow] = useState(0);
  const followKeys = () => setFollow((count) => count + 1);
  useEffect(() => {
    if (follow === 0) return;
    const box = content.current;
    const row = choice === undefined ? null : box?.querySelector<HTMLElement>(`[data-path="${CSS.escape(choice)}"]`);
    (row ?? box?.querySelector<HTMLElement>("[data-stop]") ?? box)?.focus({ preventScroll: true });
    // Only when the keyboard has moved.
  }, [follow]);

  const go = async (target: string, written = false): Promise<boolean> => {
    if (!written) setTyped(undefined);
    if (!(await walk.go(target, written))) return false;
    setTyped(undefined);
    setPointed(undefined);
    search.type("");
    setFinding(false);
    return true;
  };
  /** With a keyboard the next key belongs to the folders. A finger needs no focus. */
  const goAndFollow = async (target: string, written = false) => {
    if ((await go(target, written)) && !touch) followKeys();
  };
  const goUp = async () => {
    const up = home && place && parentOf(place, home);
    return up ? go(up) : false;
  };
  const stand = (path: string) => {
    setTyped(undefined);
    walk.stand(path, view === "columns" ? 0 : undefined);
  };
  /** The same folder stays chosen. What has been found is shown over every view, and is not gone to by this. */
  const changeView = (next: View) => {
    void setSettings({ folderView: next });
    if (search.isOn || choice === undefined) return;
    walk.show(choice);
    setPointed(undefined);
  };

  const cursor = () => {
    if (view === "columns") return columnsCursor(walk, followKeys);
    if (view === "tree") return treeCursor(walk);
    return listCursor(walk, { pointed, point: setPointed, go, goUp, moved: followKeys });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Fields, switches and buttons have keys of their own. The dialog itself has the focus when it has just been opened.
    const isOnRow = (event.target as HTMLElement).matches("[data-path], [data-stop]");
    if ((!isOnRow && event.target !== event.currentTarget) || search.isOn || place === undefined) return;
    if (event.key === "Enter") {
      // Still held down from the button that has opened the dialog, it must not take the home folder at once.
      if (event.repeat || choice === undefined || (!isOnRow && choice === home)) return;
      event.preventDefault();
      void choose(choice);
    } else if (event.key === "/" || event.key === "~") {
      // As in the windows of macOS: a path begins like this.
      event.preventDefault();
      setTyped(event.key);
      pathField.current?.focus();
    } else if (!event.nativeEvent.isComposing && keys(event, cursor())) {
      event.preventDefault();
      setTyped(undefined);
      followKeys();
    }
  };

  const onFindKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      // On a phone the key only puts the keyboard away.
      if (touch) event.currentTarget.blur();
      else if (search.hit && !event.repeat) void choose(search.hit.path);
    } else if (event.key === "ArrowDown" && !search.isOn) followKeys();
    else if (!search.lead(event)) return;
    event.preventDefault();
  };

  if (home === undefined || place === undefined || !ready) {
    return (
      <Panel ref={content} hasKeys={!touch} onCloseAutoFocus={returnFocus}>
        <WideHead />
        <div className="min-h-0 flex-1 px-4 pt-3 md:px-5">
          {failure !== undefined ? (
            <Failure title={text.folders.failed} problem={failure} onRetry={() => void walk.start()} />
          ) : isSlowToBegin ? (
            <SkeletonRows count={6} className="h-9" />
          ) : null}
        </div>
      </Panel>
    );
  }

  const way = wayTo(place, home);
  const name = nameIn(levels, home, place);
  const inside = levels[place];
  // Told under the row that was pressed, when it is there to be seen.
  const isOnRow = view === "list" && inside?.folders?.some(({ path }) => path === refusal?.target);
  const add = (path: string) => void choose(path);
  // A folder with git is most likely a project, and least of all one with calls and plans.
  const addAtOnce = contextOf === undefined ? add : undefined;
  const chosen = choice === undefined ? undefined : nameIn(levels, home, choice);

  const placeBar = <PlaceBar places={places} home={home} place={place} side={wide} onGo={(path) => void goAndFollow(path)} />;
  const pathPart = (
    <div className="flex min-w-0 flex-1 items-start gap-1">
      {view === "list" ? (
        <Button
          variant="ghost"
          size="icon"
          className="-ms-2 [&_svg]:size-4.5"
          aria-label={text.folders.up}
          title={text.folders.up}
          disabled={place === home}
          onClick={() => void goUp()}
        >
          <CornerLeftUp />
        </Button>
      ) : null}
      <PathField
        ref={pathField}
        path={underHome(place, home)}
        typed={typed}
        onType={setTyped}
        onGo={(written) => {
          if (touch) pathField.current?.blur();
          void goAndFollow(written, true);
        }}
        onDown={followKeys}
        busy={isSlowToGo}
        problem={isOnRow ? undefined : refusal?.problem}
        invalid={refusal?.written === true}
      />
    </div>
  );
  const searchPart = (
    <SearchField
      label={text.folders.find}
      value={search.words}
      onChange={search.type}
      onFocus={() => setFinding(true)}
      onKeyDown={onFindKey}
      {...(touch ? {} : search.field)}
      className={wide ? "w-64" : "flex-1"}
    />
  );

  return (
    <Panel
      ref={content}
      hasKeys={!touch}
      onCloseAutoFocus={returnFocus}
      onKeyDown={onKeyDown}
      onEscapeKeyDown={(event) => {
        // What has been typed goes first, and only then the dialog.
        if (search.words === "" && typed === undefined && refusal === undefined) return;
        event.preventDefault();
        search.type("");
        setTyped(undefined);
        walk.forgive();
      }}
    >
      {wide ? (
        <WideHead views={<ViewSwitch view={view} onChange={changeView} />}>
          {pathPart}
          {searchPart}
        </WideHead>
      ) : (
        <NarrowHead
          path={pathPart}
          search={searchPart}
          places={placeBar}
          finding={finding}
          onLeave={() => {
            search.type("");
            setFinding(false);
          }}
        />
      )}
      <div className="flex min-h-0 flex-1 border-t">
        {wide ? placeBar : null}
        {search.isOn ? (
          <div className="flex min-w-0 flex-1 flex-col">
            {search.results.length === 0 ? null : touch ? (
              <List
                label={text.folders.find}
                of={`? ${search.words}`}
                kept={scrolls.current}
                folders={search.results}
                touch
                words={search.words}
                below={({ path }) => underHome(path, home)}
                disabled={busy}
                isListed={isListed}
                onOpen={(path) => void go(path)}
                onAdd={addAtOnce}
              />
            ) : (
              <FoundList search={search} home={home} isListed={isListed} onOpen={(path) => void goAndFollow(path)} />
            )}
            <SearchState found={search.found} />
          </div>
        ) : view === "columns" ? (
          <Columns levels={levels} way={way} isListed={isListed} onStand={stand} onAgain={(path) => void walk.look(path)} />
        ) : view === "tree" ? (
          <Tree
            rows={treeRows(levels, unfolded, way)}
            place={place}
            opened={opened}
            isStop={place === home}
            touch={touch}
            isListed={isListed}
            onStand={stand}
            onFold={(path, unfold) => (unfold ? walk.unfold(path) : walk.fold(path))}
            onAgain={(path) => void walk.look(path)}
          />
        ) : (
          <OpenFolder
            level={inside}
            isLeaving={isSlowToGo}
            onAgain={() => void walk.look(place)}
            label={text.folders.inside(name)}
            of={place}
            kept={scrolls.current}
            pointed={pointed}
            onPoint={setPointed}
            touch={touch}
            disabled={busy}
            refused={isOnRow && refusal ? { path: refusal.target, problem: refusal.problem } : undefined}
            isListed={isListed}
            onOpen={(path) => void go(path)}
            onAdd={addAtOnce}
          />
        )}
      </div>
      {/* What a phone has found is gone into or added from its row, and its keyboard leaves little room */}
      {finding && !wide ? null : (
        <Footer
          says={chosen === undefined ? undefined : says(chosen, isListed(choice!))}
          usual={contextOf === FOR_COPIES ? text.copies.keep : contextOf === undefined ? text.folders.add : text.folders.connectAny}
          hint={choice === home && contextOf === undefined && !isListed(home) ? text.folders.wholeHome : undefined}
          option={isOfOne ? { label: text.context.alsoForAll, isOn: isForAll, set: setForAll } : undefined}
          busy={busy}
          problem={problem}
          onChoose={() => choice !== undefined && add(choice)}
          inMac={inMac}
          onMac={() => void chooseInMac()}
        />
      )}
      <p role="status" className="sr-only">
        {view === "list" && !search.isOn ? text.folders.nowIn(name, inside?.folders?.length ?? 0) : null}
      </p>
    </Panel>
  );
}
