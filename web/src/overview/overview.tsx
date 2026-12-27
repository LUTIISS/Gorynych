import { type ReactNode, useMemo } from "react";
import type { Project } from "@/api/types";
import { later } from "@/lib/later";
import { useSlow } from "@/lib/use-slow";
import { type BlockId, useArrangement } from "@/overview/arrangement";
import { Coming, FewNotes, FewTasks, FewTrees } from "@/overview/at-hand";
import { Block } from "@/overview/block";
import { PlaceContext, type Say, SheetContext } from "@/overview/context";
import { digests, lookAgain, make, useDigest, useFreshDigest } from "@/overview/digest";
import { ItemList } from "@/overview/items";
import { Lately } from "@/overview/lately";
import { Plan } from "@/overview/plan";
import { FirstTime, NotLoaded, NotWritten } from "@/overview/states";
import { text } from "@/text";

/** Whoever has no history in the overview does not wait for the drawing of it. */
const FewSteps = later(() => import("@/later/places").then((file) => file.FewSteps));

interface OverviewProps {
  project: Project;
  say: Say | undefined;
  /** Where the other blocks have a place of their own. These are seen then, whatever the person has hidden elsewhere. */
  only?: readonly BlockId[];
}

/** What is written by a model, and so is not there before the first time. */
const written: readonly BlockId[] = ["lately", "plan"];

/** Everything about a project in one column, in the order the person has given it. */
export function Overview({ project, say, only }: OverviewProps) {
  useFreshDigest(project.id);
  const { digest, problem, unsaved } = useDigest(project.id);
  const { order, hidden } = useArrangement();
  const place = useMemo(() => ({ project, say }), [project, say]);
  const sheet = useMemo(() => ({ lines: digests.linesOf(project.id), say }), [project.id, say]);
  const isNew = digest !== undefined && !digest.at;
  const isWanted = (id: BlockId) => (only ? only.includes(id) : !hidden.includes(id));
  const shown = order.filter((id) => isWanted(id) && !(isNew && written.includes(id)));
  const percent = digest?.plan?.percent;
  const coming = useSlow(digest === undefined) ? <Coming /> : null;

  const blocks: Record<BlockId, () => ReactNode> = {
    lately: () => (digest ? <Lately lines={digest.lately} /> : coming),
    plan: () => (digest ? <Plan plan={digest.plan} /> : coming),
    next: () => (digest ? <ItemList list="next" items={digest.next} unsaved={unsaved} /> : coming),
    remember: () => (digest ? <ItemList list="remember" items={digest.remember} unsaved={unsaved} /> : coming),
    tasks: () => <FewTasks />,
    trees: () => <FewTrees />,
    history: () => <FewSteps />,
    notes: () => <FewNotes />,
  };
  const sides: Partial<Record<BlockId, ReactNode>> = {
    plan:
      percent === undefined ? null : (
        <span className="font-semibold text-foreground tabular-nums">{text.common.percent(percent)}</span>
      ),
  };

  return (
    <PlaceContext value={place}>
      <SheetContext value={sheet}>
        {problem === undefined ? null : <NotLoaded problem={problem} onRetry={() => lookAgain(project.id)} />}
        {digest?.problem && !digest.making ? (
          <NotWritten problem={digest.problem} onRetry={() => void make(project.id)} />
        ) : null}
        <FirstTime
          sheet={digest}
          making={text.overview.makingFirst}
          none={text.overview.none}
          willWrite={text.overview.willWrite}
          onMake={() => void make(project.id)}
        />
        {shown.length === 0 ? <p className="p-4 text-small text-muted-foreground">{text.overview.nothingShown}</p> : null}
        {/* Without a connection there is nothing to say about any of them */}
        {problem === undefined
          ? shown.map((id) => (
              <Block key={id} id={id} side={sides[id]}>
                {blocks[id]()}
              </Block>
            ))
          : null}
      </SheetContext>
    </PlaceContext>
  );
}
