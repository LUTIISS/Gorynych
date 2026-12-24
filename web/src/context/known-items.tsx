import { FolderPlus, NotebookText, TriangleAlert } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useLocation } from "wouter";
import type { ContextFolder, Project } from "@/api/types";
import { menuItem, menuLine } from "@/components/ui/menu";
import { nameOf } from "@/folders/paths";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { ago } from "@/lib/time";
import { contextAddress, isAlone } from "@/lib/windows";
import { providerNames, text } from "@/text";
import { useContextOf, useFolderFacts } from "./shelf";

/** What the agents of a chat know, as a part of a menu, and the way to one folder more. */
export function KnownItems({ project }: { project: Project }) {
  const known = useContextOf(project);
  const { facts } = useFolderFacts(project.id, known);
  const [, navigate] = useLocation();
  const overlay = useOverlay();
  const words = text.context;
  return (
    <DropdownMenu.Group>
      <DropdownMenu.Label className="px-2.5 pt-2 pb-1 text-label text-muted-foreground">{words.known}</DropdownMenu.Label>
      <p className="px-2.5 pb-1.5">{words.knownProject(project.name)}</p>
      {known.map((path) => {
        const line = <Known path={path} facts={facts.get(path)} />;
        const looks = "flex min-h-control items-start gap-2.5 px-2.5 py-2 [&_svg]:size-4 [&_svg]:shrink-0";
        // From a window of its own nothing leads to other places.
        return isAlone() ? (
          <div key={path} className={looks}>
            {line}
          </div>
        ) : (
          <DropdownMenu.Item
            key={path}
            onSelect={() => navigate(contextAddress(project.id))}
            className={cn(menuItem, looks)}
          >
            {line}
          </DropdownMenu.Item>
        );
      })}
      <DropdownMenu.Separator className={menuLine} />
      <DropdownMenu.Item onSelect={() => overlay.open("folders", project.id)} className={menuItem}>
        <FolderPlus className="text-muted-foreground" />
        {words.connectLong}
      </DropdownMenu.Item>
    </DropdownMenu.Group>
  );
}

function Known({ path, facts }: { path: string; facts: ContextFolder | undefined }) {
  const isWell = !facts || facts.access === "there";
  return (
    <>
      {isWell ? <NotebookText className="mt-0.5 text-muted-foreground" /> : <TriangleAlert className="mt-0.5 text-warning" />}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{nameOf(path)}</span>
        {facts ? (
          <span className="block text-muted-foreground">
            <Short facts={facts} />
          </span>
        ) : null}
      </span>
    </>
  );
}

/** One line of it: here one looks whether they know something, and not how much. */
function Short({ facts: { access, notes, changed, read } }: { facts: ContextFolder }) {
  const now = useNow();
  const words = text.context.state;
  if (access !== "there") return words[access];
  if (read) return words.read(providerNames[read.provider], ago(read.at, now));
  return notes > 0 && changed ? words.notes(notes, ago(changed, now)) : words.unread;
}
