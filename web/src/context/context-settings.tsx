import { ChevronRight, FolderPlus, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { nameOf } from "@/folders/paths";
import { lately } from "@/lib/chats";
import { useOverlay } from "@/lib/overlay";
import { contextAddress } from "@/lib/windows";
import { Toggle } from "@/overview/plan";
import { Labelled } from "@/settings/parts";
import { data, useData } from "@/state/data";
import { text } from "@/text";
import { ALL } from "./context";
import { disconnect } from "./connect";
import { Disconnect } from "./context-part";
import { FolderLine } from "./folder-line";
import { useFolderFacts } from "./shelf";

const FEW = 5;

/** Everything about the folders in one place, for whoever looks for it in the settings. */
export function ContextSettings() {
  const shared = useData(({ sources }) => sources);
  const { facts, isLoading } = useFolderFacts(ALL, shared);
  const overlay = useOverlay();
  const words = text.context;
  return (
    <>
      <div className="flex flex-col gap-2 text-small">
        <p className="text-soft-foreground">{words.lead}</p>
        <p className="text-muted-foreground">{words.promise}</p>
      </div>
      <Labelled label={words.forAll} hint={words.forAllHint}>
        {shared.length > 0 ? (
          <ul aria-label={words.forAll} className="w-full divide-y rounded-xl border bg-card">
            {shared.map((path) => (
              <FolderLine key={path} path={path} facts={facts.get(path)} isLooking={isLoading}>
                <Disconnect path={path} onPress={() => disconnect(undefined, path)} />
              </FolderLine>
            ))}
          </ul>
        ) : null}
        <Button onClick={() => overlay.open("folders", ALL)}>
          <FolderPlus />
          {words.connect}
        </Button>
      </Labelled>
      <OfProjects />
    </>
  );
}

/** Each project with its own folders. Those that have some come first. */
function OfProjects() {
  const projects = useData((data) => data.projects);
  const [showsAll, setShowsAll] = useState(false);
  const overlay = useOverlay();
  const words = text.context;
  const ordered = useMemo(
    // Chats are read, not followed: a list that is being read does not change its order.
    () => lately(projects, data.get().chats).toSorted((a, b) => Number(!a.sources) - Number(!b.sources)),
    [projects],
  );
  if (ordered.length === 0) return null;
  const isLong = ordered.length > FEW + 1;
  return (
    <Labelled label={words.forOne}>
      <ul aria-label={words.forOne} className="w-full divide-y rounded-xl border bg-card">
        {(isLong && !showsAll ? ordered.slice(0, FEW) : ordered).map(({ id, name, sources = [] }) => (
          <li key={id} className="relative flex min-h-12 items-center gap-2 ps-4 pe-1.5 transition-colors duration-150 first:rounded-t-xl last:rounded-b-xl has-[[data-page]:hover]:bg-hover">
            <Link href={contextAddress(id)} data-page aria-label={words.ofProject(name)} className="absolute inset-0 rounded-[inherit]" />
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <span className="min-w-0 truncate text-small text-muted-foreground">
              {sources.length > 0 ? sources.map(nameOf).join(", ") : words.noneYet}
            </span>
            {sources.length > 0 ? (
              <ChevronRight aria-hidden="true" className="mx-3 size-4 shrink-0 text-muted-foreground" />
            ) : (
              <Button
                variant="ghost"
                size="icon"
                className="relative [&_svg]:size-4"
                aria-label={words.connectTo(name)}
                title={words.connectTo(name)}
                onClick={() => overlay.open("folders", id)}
              >
                <Plus />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {isLong ? (
        <Toggle isOpen={showsAll} onClick={() => setShowsAll(!showsAll)}>
          {showsAll ? text.overview.less : text.overview.stepsMore(ordered.length - FEW)}
        </Toggle>
      ) : null}
    </Labelled>
  );
}
