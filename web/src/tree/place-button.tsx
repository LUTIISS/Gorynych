import { Check, ChevronDown, Folder, GitBranch, GitBranchPlus, HardDrive } from "lucide-react";
import { Popover } from "radix-ui";
import { type ReactNode, useId, useState } from "react";
import { Link } from "wouter";
import type { Chat, Project, Tree } from "@/api/types";
import { StatusSlot } from "@/components/chat-status";
import { menuPanel } from "@/components/ui/menu";
import { placeOf, working } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { worktreesAddress, keepOff } from "@/lib/windows";
import { ownOf } from "@/project/tree-line";
import { useTrees } from "@/project/shelf";
import { useData } from "@/state/data";
import { text } from "@/text";
import type { TreePlace } from "./state";

interface PlaceButtonProps {
  place: TreePlace & { project: Project };
  onGo(place: TreePlace): void;
}

/** Where one is, and the way to every other place: the working copies of this project with who works there, and the other projects. */
export function PlaceButton({ place: { projectId, at, project }, onGo }: PlaceButtonProps) {
  const [isOpen, setOpen] = useState(false);
  const { value: trees = [] } = useTrees(projectId);
  const projects = useData((data) => data.projects);
  const chats = useData((data) => data.chats);
  const own = ownOf(trees, project);
  const branch = at === undefined ? own?.branch : trees.find(({ path }) => path === at)?.branch;
  const words = text.tree;
  const go = (place: TreePlace) => {
    setOpen(false);
    onGo(place);
  };
  const chatsIn = (path: string) => chats.filter((chat) => chat.projectId === projectId && placeOf(chat) === "chats" && (chat.folder ?? project.path) === path);
  return (
    <Popover.Root open={isOpen} onOpenChange={setOpen}>
      <Popover.Trigger className="mx-2.5 mb-1 flex min-h-row min-w-0 shrink-0 items-center gap-2 rounded-lg px-2 text-start text-small transition-colors duration-150 hover:bg-hover data-[state=open]:bg-hover">
        {at === undefined ? <Folder aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /> : <GitBranch aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 truncate font-medium">{project.name}</span>
        {branch || at !== undefined ? <span className="min-w-0 flex-1 truncate text-muted-foreground">{branch ?? at?.split("/").at(-1)}</span> : <span className="flex-1" />}
        <span className="sr-only">{words.elsewhere}</span>
        <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={4} collisionPadding={keepOff(8)} aria-label={words.elsewhere} className={cn(menuPanel, "w-80 outline-none")}>
          <Group title={project.name}>
            <Place isHere={at === undefined} icon={<Folder />} name={words.folderOf} beside={own?.branch} onPress={() => go({ projectId })}>
              <Work tree={own} chats={chatsIn(project.path)} />
            </Place>
            {trees
              .filter((tree) => tree !== own && !tree.gone)
              .map((tree) => (
                <Place key={tree.path} isHere={at === tree.path} icon={<GitBranch />} name={tree.branch ?? text.trees.noBranch} onPress={() => go({ projectId, at: tree.path })}>
                  <Work tree={tree} chats={chatsIn(tree.path)} />
                </Place>
              ))}
            {trees.length > 0 ? (
              <li>
                <Link href={worktreesAddress(projectId, true)} onClick={() => setOpen(false)} className={further}>
                  <GitBranchPlus aria-hidden="true" />
                  {text.trees.add}
                </Link>
                <Link href={worktreesAddress(projectId)} onClick={() => setOpen(false)} className={further}>
                  <HardDrive aria-hidden="true" />
                  {words.allCopies}
                </Link>
              </li>
            ) : null}
          </Group>
          {projects.length > 1 ? (
            <Group title={words.others}>
              {projects
                .filter(({ id }) => id !== projectId)
                .map(({ id, name }) => (
                  <Place key={id} isHere={false} icon={<Folder />} name={name} onPress={() => go({ projectId: id })} />
                ))}
            </Group>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** What leads further, below the places themselves. */
const further = cn(
  "flex min-h-control items-center gap-2.5 rounded-md px-2.5 py-1.5 text-small text-soft-foreground hover:bg-hover hover:text-foreground",
  "[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
);

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="not-first:mt-1 not-first:border-t not-first:pt-1">
      <h2 id={id} className="truncate px-2.5 pt-1.5 pb-1 text-label text-muted-foreground">
        {title}
      </h2>
      <ul>{children}</ul>
    </section>
  );
}

interface PlaceProps {
  isHere: boolean;
  icon: ReactNode;
  name: string;
  beside?: string;
  onPress(): void;
  children?: ReactNode;
}

function Place({ isHere, icon, name, beside, onPress, children }: PlaceProps) {
  return (
    <li>
      <button
        type="button"
        aria-current={isHere || undefined}
        onClick={onPress}
        className="flex min-h-control w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-start text-small hover:bg-hover [&_svg]:size-4 [&_svg]:shrink-0 [&>svg]:text-muted-foreground"
      >
        {icon}
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="truncate">{name}</span>
            {beside ? <span className="truncate text-muted-foreground">{beside}</span> : null}
          </span>
          {children}
        </span>
        {isHere ? <Check /> : null}
      </button>
    </li>
  );
}

/** What is going on in a folder: what nobody has committed, and which chats live there. */
function Work({ tree, chats }: { tree: Tree | undefined; chats: Chat[] }) {
  if (!tree) return null;
  const busy = chats.flatMap(working);
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground tabular-nums">
      {busy.length > 0 ? <StatusSlot status="works" members={busy} /> : null}
      <span className="truncate">
        {[tree.changed > 0 ? text.trees.changed(tree.changed) : text.trees.clean, chats.length > 0 ? text.projects.chats(chats.length) : undefined]
          .filter(Boolean)
          .join(", ")}
      </span>
    </span>
  );
}
