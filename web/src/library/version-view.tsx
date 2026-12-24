import { History as HistoryIcon, X } from "lucide-react";
import { useMemo, useState } from "react";
import { restoreSkill } from "@/api/calls";
import { problemText } from "@/api/request";
import type { KeptVersion, OpenedSkill } from "@/api/types";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useNow } from "@/lib/hooks";
import { moment } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { Changes, Count } from "@/library/changes";
import { filesOf } from "@/library/difference";
import { folderOf, whoOf } from "@/library/history";
import { putOpened, useVersion } from "@/library/shelf";
import { hideNotice, showNotice } from "@/state/notice";
import { text } from "@/text";

interface VersionViewProps {
  opened: OpenedSkill;
  version: string;
  /** The history stands beside it. Otherwise the arrow of the page leads back to it. */
  isBeside: boolean;
  onClose(): void;
}

/** What was changed in one version, and the way back to it. */
export function VersionView({ opened, version, isBeside, onClose }: VersionViewProps) {
  const { value, isLoading, problem, again } = useVersion(opened.skill.id, version);
  const isSlow = useSlow(isLoading);
  const files = useMemo(() => value && filesOf(value.changes), [value]);
  const about = opened.versions.find(({ id }) => id === version);
  const words = text.library;
  return (
    <article className="flex flex-col gap-5">
      {about ? <About opened={opened} version={about} isBeside={isBeside} onClose={onClose} /> : null}
      {files ? (
        <Changes files={files} />
      ) : problem !== undefined ? (
        <Failure title={text.common.failed} problem={words.failed(problem)} onRetry={again} />
      ) : isSlow ? (
        <SkeletonRows count={2} className="h-24 rounded-lg" />
      ) : null}
    </article>
  );
}

interface AboutProps extends Omit<VersionViewProps, "version"> {
  version: KeptVersion;
}

function About({ opened: { skill, version: newest }, version, isBeside, onClose }: AboutProps) {
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const { id, at, by, note, place, added, removed } = version;
  const words = text.library;

  const bringBack = async (wanted: string) => putOpened(await restoreSkill(skill.id, wanted));
  // What was there before is a version as well, so this can be taken back in the same way.
  const undo = () => {
    hideNotice();
    void bringBack(newest).catch((error: unknown) => showNotice(words.failed(problemText(error))));
  };
  const restore = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await bringBack(id);
      showNotice(words.cameBack(moment(at, now)), skill.gone ? undefined : { label: text.actions.undo, run: undo });
      onClose();
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  const isNow = id === newest && !skill.gone;
  return (
    <header className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-title font-semibold">
            {whoOf(version, now)}
            <Count added={added} removed={removed} />
          </h2>
          <p className="text-small text-muted-foreground">
            <time dateTime={at}>{moment(at, now)}</time>
            {place ? <span className="ms-3">{words.copyIn(folderOf(place))}</span> : null}
          </p>
          {note && by !== "restore" ? <p className="mt-1.5">{note}</p> : null}
        </div>
        {isBeside ? (
          <Button variant="ghost" size="icon" aria-label={words.toText} title={words.toText} onClick={onClose} className="-me-2">
            <X />
          </Button>
        ) : null}
      </div>
      {isNow ? (
        <p className="text-small text-muted-foreground">{words.now}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button disabled={busy} onClick={restore}>
            <HistoryIcon />
            {words.restore}
          </Button>
          <p className="text-small text-muted-foreground">{skill.gone ? words.goneText : words.restoreText}</p>
        </div>
      )}
      {problem ? (
        <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {problem}
        </p>
      ) : null}
    </header>
  );
}
