import { exportAddress } from "@/api/calls";
import type { Copies } from "@/api/types";
import { Failure } from "@/components/states";
import { Button } from "@/components/ui/button";
import { copyNow, FOR_COPIES, keepIn, showInFinder, useCopies } from "@/copies/copies";
import { saidTime } from "@/copies/when";
import { useNow } from "@/lib/hooks";
import { onThisMac } from "@/lib/link";
import { useOverlay } from "@/lib/overlay";
import { shortPath } from "@/lib/path";
import { sizeText } from "@/lib/size";
import { inApp } from "@/lib/windows";
import { Progress } from "@/sessions/bring/progress";
import { Labelled, Line } from "@/settings/parts";
import { text } from "@/text";

/** Where the chats are, whether they can get lost, and how they come back. */
export function CopiesSettings() {
  const { copies, problem, again } = useCopies();
  const words = text.copies;
  return (
    <>
      <div className="flex flex-col gap-2 text-small text-pretty text-soft-foreground">
        <p>
          {words.where} {copies ? <Path>{copies.data}</Path> : null}
        </p>
        <p>{words.afterwards}</p>
      </div>
      {copies ? (
        <Card copies={copies} />
      ) : problem !== undefined ? (
        <Failure title={text.common.failed} problem={problem} onRetry={again} />
      ) : (
        <div role="status" aria-label={text.common.loading} className="skeleton h-32 rounded-xl" />
      )}
      <p className="text-small text-muted-foreground">
        {words.without}
        {onThisMac() ? null : ` ${words.onlyOnTheMac}`}
      </p>
      <Line id="files">
        <Labelled label={words.asFiles} hint={words.asFilesText}>
          <Button asChild>
            {/* As a download, and not as a page to go to */}
            <a href={exportAddress} download="">
              {words.download}
            </a>
          </Button>
        </Labelled>
      </Line>
    </>
  );
}

const Path = ({ children }: { children: string }) => (
  <span title={children} className="wrap-anywhere text-foreground">
    {shortPath(children)}
  </span>
);

function Card({ copies }: { copies: Copies }) {
  const now = useNow();
  const overlay = useOverlay();
  const { list, folder, files, isUsual, doing, problem } = copies;
  const last = list[0];
  const words = text.copies;
  const atHome = onThisMac();
  return (
    <div className="rounded-xl border bg-card">
      <div className="flex items-center gap-x-4 gap-y-2.5 px-4 py-3 max-sm:flex-col max-sm:items-start">
        <div role="status" className="min-w-0 flex-1">
          <p className="font-medium tabular-nums">
            {doing?.kind === "returning"
              ? words.returning(doing.done, doing.total)
              : doing
                ? words.copying
                : last
                  ? words.last(saidTime(last.at, now))
                  : words.none}
          </p>
          <p className="text-small text-muted-foreground">
            {last ? (files > 0 ? words.sizeWithFiles(sizeText(last.size), sizeText(files)) : sizeText(last.size)) : words.noneText}
          </p>
        </div>
        <Button disabled={doing !== undefined} onClick={() => void copyNow()}>
          {words.now}
        </Button>
      </div>
      {doing ? (
        <Progress
          done={doing.kind === "returning" ? doing.done : 0}
          total={doing.kind === "returning" ? doing.total : 0}
          label={doing.kind === "returning" ? words.back : words.copying}
          className="mx-4 mb-3"
        />
      ) : null}
      {problem ? (
        <p role="alert" className="mx-4 mb-3 rounded-lg bg-warning-tint px-3 py-2 text-small text-warning wrap-anywhere">
          {words.failed(problem)}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 border-t px-4 py-3 text-small">
        <p className="text-soft-foreground">
          {words.kept} <Path>{folder}</Path>
        </p>
        <div className="-mx-3 flex flex-wrap">
          {atHome && last ? (
            <Button variant="ghost" size="compact" disabled={doing !== undefined} onClick={() => overlay.open("return")}>
              {words.back}
            </Button>
          ) : null}
          {inApp() && last ? (
            <Button variant="ghost" size="compact" onClick={() => void showInFinder(last.name)}>
              {words.reveal}
            </Button>
          ) : null}
          {atHome ? (
            <Button variant="ghost" size="compact" onClick={() => overlay.open("folders", FOR_COPIES)}>
              {words.another}
            </Button>
          ) : null}
          {atHome && !isUsual ? (
            <Button variant="ghost" size="compact" onClick={() => void keepIn(null)}>
              {words.usual}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
