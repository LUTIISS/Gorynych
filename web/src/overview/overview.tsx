import { type ReactNode, useMemo } from "react";
import type { Digest, Project } from "@/api/types";
import { Button } from "@/components/ui/button";
import { useOverlay } from "@/lib/overlay";
import { useSlow } from "@/lib/use-slow";
import { type BlockId, useArrangement } from "@/overview/arrangement";
import { Coming, FewNotes, FewTasks, FewTrees } from "@/overview/at-hand";
import { Block } from "@/overview/block";
import { PlaceContext, type Say, usePlace } from "@/overview/context";
import { lookAgain, make, useDigest, useFreshDigest } from "@/overview/digest";
import { ItemList } from "@/overview/items";
import { Lately } from "@/overview/lately";
import { Plan } from "@/overview/plan";
import { readChosen, writerName, writerOf } from "@/overview/writer";
import { useData } from "@/state/data";
import { useSetting } from "@/state/settings";
import { text } from "@/text";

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
      {problem === undefined ? null : <NotLoaded problem={problem} />}
      {digest?.problem && !digest.making ? <NotWritten problem={digest.problem} /> : null}
      <FirstTime digest={digest} />
      {shown.length === 0 ? <p className="p-4 text-small text-muted-foreground">{text.overview.nothingShown}</p> : null}
      {/* Without a connection there is nothing to say about any of them */}
      {problem === undefined
        ? shown.map((id) => (
            <Block key={id} id={id} side={sides[id]}>
              {blocks[id]()}
            </Block>
          ))
        : null}
    </PlaceContext>
  );
}

/** Before the first one: who will write it and from what. It costs a little, so it begins with a press. */
function FirstTime({ digest }: { digest: Digest | undefined }) {
  const { project } = usePlace();
  const accounts = useData((data) => data.accounts);
  const chosen = useSetting("digest", asItIs);
  const overlay = useOverlay();
  const words = text.overview;
  if (!digest || digest.at) return null;
  if (digest.making) {
    return (
      <div className="px-4 py-3">
        <p role="status" className="flex items-center gap-2 text-small text-soft-foreground">
          <span className="flex w-4 shrink-0 justify-center">
            <span className="size-1.5 animate-breathe rounded-full bg-current" />
          </span>
          {words.makingFirst}
        </p>
        <Coming lines={3} />
      </div>
    );
  }
  const writer = writerOf(accounts, readChosen(chosen));
  // Right after the start of the Mac nobody is known to be signed in, and most likely somebody is.
  const isKnown = !accounts.some(({ status }) => status === "checking");
  const name = writer ? writerName(writer) : isKnown ? undefined : words.somebody;
  return (
    <div className="flex flex-col items-start gap-3 px-4 py-4 text-small">
      <div>
        <h3 className="font-semibold">{words.none}</h3>
        <p className="mt-0.5 text-soft-foreground">{name ? words.willWrite(name) : words.nobodyWrites}</p>
      </div>
      {name ? (
        <Button variant="primary" onClick={() => void make(project.id)}>
          {words.make}
        </Button>
      ) : (
        <Button onClick={() => overlay.open("add-account")}>{text.accounts.addAny}</Button>
      )}
    </div>
  );
}

const asItIs = (value: unknown) => value;

/** The old one stays as it was, and this is why there is no new one. */
function NotWritten({ problem }: { problem: string }) {
  const { project } = usePlace();
  return (
    <div className="flex items-center gap-2 bg-danger-tint py-2 ps-4 pe-2 text-small text-danger">
      <p role="alert" className="min-w-0 flex-1 wrap-anywhere">
        {text.overview.failed(problem)}
      </p>
      <Button variant="ghost" size="compact" className="text-danger" onClick={() => void make(project.id)}>
        {text.common.retry}
      </Button>
    </div>
  );
}

function NotLoaded({ problem }: { problem: string }) {
  const { project } = usePlace();
  return (
    <div role="alert" className="flex flex-col items-start gap-3 p-4 text-small">
      <div>
        <p className="font-semibold">{text.overview.loadFailed}</p>
        <p className="mt-0.5 text-soft-foreground">{problem}</p>
      </div>
      <Button onClick={() => lookAgain(project.id)}>{text.common.retry}</Button>
    </div>
  );
}
