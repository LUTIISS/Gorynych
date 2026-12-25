import { ChevronRight, GitBranch, GitBranchPlus, Trash2 } from "lucide-react";
import { type ReactNode, useId, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import { addTree } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Worktrees, FreeBranch, Worktree } from "@/api/types";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { placeOf } from "@/lib/chats";
import { useNow } from "@/lib/hooks";
import { sizeText } from "@/lib/size";
import { shortAgo } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { projectAddress, worktreesAddress } from "@/lib/windows";
import { PlaceContext, usePlace } from "@/overview/context";
import { Row } from "@/overview/row";
import { useSayInNewChat } from "@/overview/say";
import { ProjectScreen } from "@/project/project-screen";
import { trees } from "@/project/shelf";
import { branchOf, chatsAt, ownOf } from "@/project/tree-line";
import { AddCopy } from "@/project/trees-part";
import { Screen } from "@/shell/screen";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { text } from "@/text";
import { WorktreeRow } from "./worktree-row";
import { RemoveAll, RemoveCopy } from "./remove";
import { endSweep, useWorktreesOf, useSweep } from "./shelf";
import { arranged, type Placed, type Standing, weightOf } from "./standing";

/** Everything about the folders in which a project lies: how they hang together, who works where, and what may go. */
export function WorktreesScreen({ id }: { id: string }) {
  const project = useData((data) => data.projects.find((one) => one.id === id));
  const say = useSayInNewChat(id);
  const place = useMemo(() => project && { project, say }, [project, say]);
  // It has the words for a project that is not there, or not yet.
  if (!place) return <ProjectScreen id={id} />;
  return (
    <PlaceContext value={place}>
      <Whole key={id} />
    </PlaceContext>
  );
}

function Whole() {
  const { project } = usePlace();
  const [params] = useSearchParams();
  const [, navigate] = useLocation();
  const { value, problem, again } = useWorktreesOf(project.id);
  const isSlow = useSlow(value === undefined && problem === undefined);
  const isAdding = params.has("new");
  const isRepository = value !== undefined && value.copies.length > 0;
  const setAdding = (adds: boolean) => navigate(worktreesAddress(project.id, adds), { replace: true });
  const words = text.trees;
  return (
    <Screen
      title={words.title}
      below={project.name}
      back={projectAddress(project.id)}
      isDeep
      actions={
        isRepository ? (
          <Button variant="primary" aria-expanded={isAdding} onClick={() => setAdding(!isAdding)} className="max-sm:w-control max-sm:px-0">
            <GitBranchPlus />
            <span className="max-sm:sr-only">{words.add}</span>
          </Button>
        ) : undefined
      }
    >
      {isAdding && isRepository ? (
        <div className="mb-5 overflow-hidden rounded-xl border">
          <AddCopy onDone={() => setAdding(false)} onMade={again} />
        </div>
      ) : null}
      {value ? (
        isRepository ? (
          <Picture said={value} />
        ) : (
          <p className="text-soft-foreground">{words.none}</p>
        )
      ) : problem !== undefined ? (
        <Failure title={words.title} problem={words.failed(problem)} onRetry={again} />
      ) : isSlow ? (
        <SkeletonRows count={5} className="h-16 rounded-xl" />
      ) : null}
    </Screen>
  );
}

/** The main branch from top to bottom, and everything that hangs on it. */
function Picture({ said }: { said: Worktrees }) {
  const { project } = usePlace();
  const now = useNow();
  const chats = useData((data) => data.chats);
  const sweep = useSweep(project.id);
  const [removing, setRemoving] = useState<Worktree>();
  const [removingAll, setRemovingAll] = useState<readonly Worktree[]>();
  const words = text.worktrees;
  const own = ownOf(said.copies, project);
  const first = said.copies.find(({ main }) => main);
  const chatsIn = (copy: Worktree) => chatsAt(chats, project, copy === own ? project.path : copy.path).filter((chat) => placeOf(chat) === "chats");
  const { working, unsaved, free } = arranged(said.copies, chatsIn, now, own?.path);
  const main = said.main ?? (first ? branchOf(first) : "");
  const going = free.map(({ copy }) => copy);
  const weight = weightOf(going);
  const isAlone = said.copies.length === 1;

  const rows = (standing: Standing, placed: Placed[]) =>
    placed.map((one) => (
      <WorktreeRow
        key={one.copy.path}
        placed={one}
        standing={standing}
        said={said}
        now={now}
        isOwn={one.copy === own}
        isGoing={sweep?.path === one.copy.path}
        onRemove={one.copy === own ? undefined : () => setRemoving(one.copy)}
      />
    ));

  return (
    <>
      <p className="max-w-read text-soft-foreground">{isAlone ? words.single : words.lead(main)}</p>
      <p role="status" className="mt-2 text-small text-muted-foreground tabular-nums">
        {said.counting ? words.counting : words.weight(said.copies.filter(({ gone }) => !gone).length, sizeText(weightOf(said.copies)))}
      </p>
      <div className="relative mt-5">
        {isAlone ? null : <span aria-hidden="true" className="absolute top-4 bottom-8 start-1.75 w-0.5 rounded-full bg-border" />}
        <ul aria-label={text.trees.isMain}>{first ? <WorktreeRow placed={{ copy: first, chats: chatsIn(first) }} said={said} now={now} isOwn={first === own} /> : null}</ul>
        <Group standing="working" count={working.length}>
          {rows("working", working)}
        </Group>
        <Group standing="unsaved" count={unsaved.length} about={words.unsavedAbout}>
          {rows("unsaved", unsaved)}
        </Group>
        <Group
          standing="free"
          count={free.length}
          about={words.freeAbout(weight > 0 ? sizeText(weight) : undefined)}
          side={
            sweep ? (
              <span className="flex shrink-0 items-center gap-1">
                <span role="status" className="text-small text-muted-foreground tabular-nums">
                  {words.progress(sweep.at, sweep.of)}
                </span>
                <Button variant="ghost" size="compact" disabled={sweep.isEnding} onClick={endSweep}>
                  {words.stop}
                </Button>
              </span>
            ) : going.length > 1 ? (
              <Button size="compact" onClick={() => setRemovingAll(going)}>
                <Trash2 />
                {words.removeAll(going.length)}
              </Button>
            ) : undefined
          }
        >
          {rows("free", free)}
        </Group>
      </div>
      {said.branches.length > 0 ? <Branches branches={said.branches} main={main} now={now} /> : null}
      <RemoveCopy path={removing?.path} branch={removing && branchOf(removing)} onClose={() => setRemoving(undefined)} />
      <RemoveAll all={removingAll} onClose={() => setRemovingAll(undefined)} />
    </>
  );
}

interface GroupProps {
  standing: Standing;
  count: number;
  about?: string;
  /** What can be done with all of them. */
  side?: ReactNode;
  children: ReactNode;
}

function Group({ standing, count, about, side, children }: GroupProps) {
  const heading = useId();
  if (count === 0) return null;
  return (
    <section aria-labelledby={heading} className="ps-6 pt-4">
      <div className="flex min-h-control items-center gap-2 pb-1">
        <div className="min-w-0 flex-1">
          <h2 id={heading} className="font-semibold">
            {text.worktrees.standings[standing]}
          </h2>
          {about ? <p className="text-small text-muted-foreground">{about}</p> : null}
        </div>
        {side}
      </div>
      <ul aria-labelledby={heading}>{children}</ul>
    </section>
  );
}

/** Branches that lie in no folder. Work of last month is often there, and nobody remembers it. */
function Branches({ branches, main, now }: { branches: FreeBranch[]; main: string; now: number }) {
  const { project } = usePlace();
  const [opening, setOpening] = useState<string>();
  const { again } = useWorktreesOf(project.id);
  const words = text.worktrees;
  const open = async (branch: string) => {
    if (opening !== undefined) return;
    setOpening(branch);
    try {
      const tree = await addTree(project.id, branch);
      trees.change(project.id, (all) => [...all.filter(({ path }) => path !== tree.path), tree]);
      again();
      showNotice(text.trees.created(branchOf(tree)));
    } catch (error) {
      showNotice(problemText(error));
    } finally {
      setOpening(undefined);
    }
  };
  return (
    <details className="group mt-6 border-t pt-2">
      <summary className="-ms-1 flex min-h-control cursor-pointer list-none items-center gap-1.5 rounded-md text-small font-medium text-soft-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden="true" className="size-4 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none" />
        {words.branches(branches.length)}
      </summary>
      <ul className="px-2 pt-1">
        {branches.map(({ name, at, subject, merged, alone }) => (
          <Row
            key={name}
            mark={<GitBranch aria-hidden="true" className="text-muted-foreground" />}
            menu={{ label: text.trees.actions(name), groups: [[{ label: words.openBranch, icon: GitBranchPlus, run: () => void open(name) }]] }}
          >
            <p className="flex min-w-0 items-baseline gap-2">
              <span className="min-w-0 truncate">{name}</span>
              <time dateTime={at} className="ms-auto shrink-0 text-label text-muted-foreground tabular-nums pointer-fine:group-hover/line:invisible">
                {shortAgo(at, now)}
              </time>
            </p>
            <p className="truncate text-muted-foreground">
              {[merged ? words.branchMerged(main) : alone ? words.branchAlone : undefined, subject].filter(Boolean).join(", ")}
            </p>
          </Row>
        ))}
      </ul>
    </details>
  );
}
