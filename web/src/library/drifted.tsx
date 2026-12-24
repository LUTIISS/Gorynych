import { useMemo, useState } from "react";
import { joinSkill } from "@/api/calls";
import { problemText } from "@/api/request";
import type { KeptPlace, OpenedSkill } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { sizeText } from "@/lib/size";
import { Hunks, Sides } from "@/library/changes";
import { linesOf } from "@/library/desk";
import { compare } from "@/library/difference";
import { folderOf } from "@/library/history";
import { hasDraft, putOpened, useDrafts, useSkill } from "@/library/shelf";
import { showNotice } from "@/state/notice";
import { providerNames, text } from "@/text";

interface DriftedProps {
  opened: OpenedSkill;
  /** The copy that was chosen is still on its way, and `opened` is the main one. */
  isComing: boolean;
  /** The copy whose text is shown. Undefined is the main one. */
  place: string | undefined;
  onPlace(place: string | undefined): void;
}

const whoReads = ({ programs }: KeptPlace) => text.common.names(programs.map((program) => providerNames[program]));

/** Copies of one skill that are not the same any more: which one is shown, how they differ, and the way to make them one. */
export function Drifted({ opened, isComing, place, onPlace }: DriftedProps) {
  const { skill } = opened;
  const [isCompared, setCompared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const isUnsaved = hasDraft(useDrafts(), skill.id);
  const words = text.library;
  // Those that are the same as the main one stand together with it.
  const [main, ...others] = skill.places.filter(({ same }, at) => at === 0 || !same);
  if (!main) return null;
  const all = [main, ...others];
  const shown = all.find(({ path }) => path === place) ?? main;
  const other = shown === main ? others[0] : main;

  const join = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      putOpened(await joinSkill(skill.id, shown.path));
      showNotice(words.joined);
      onPlace(undefined);
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  return (
    <section aria-label={words.drifted} className="flex flex-col gap-3 rounded-xl border border-warning-mark/50 bg-warning-tint/50 p-3.5">
      <div>
        <h2 className="font-medium">{words.drifted}</h2>
        <p className="mt-0.5 text-small text-soft-foreground">{words.driftedText(all.map(whoReads))}</p>
      </div>
      <Segmented
        label={words.whose}
        value={shown.path}
        options={all.map((one) => ({ value: one.path, label: whoReads(one) }))}
        onChange={(path) => onPlace(path === main.path ? undefined : path)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={busy || isUnsaved || isComing} onClick={join}>
          {words.join}
        </Button>
        <Button variant="ghost" aria-expanded={isCompared} onClick={() => setCompared(!isCompared)}>
          {words.difference}
        </Button>
        <span className="min-w-0 truncate text-small text-muted-foreground">
          {isUnsaved ? words.driftedUnsaved : <span className="font-mono">{folderOf(shown.path)}</span>}
        </span>
      </div>
      {problem ? (
        <p role="alert" className="text-small text-danger">
          {problem}
        </p>
      ) : null}
      {isCompared && other && !isComing ? (
        <Difference
          opened={opened}
          here={whoReads(shown)}
          there={whoReads(other)}
          place={other === main ? undefined : other.path}
        />
      ) : null}
    </section>
  );
}

interface DifferenceProps {
  opened: OpenedSkill;
  /** Who reads the copy that is shown, and who the other one. */
  here: string;
  there: string;
  place: string | undefined;
}

/** How the copy that is shown differs from the other one. */
function Difference({ opened, here: owner, there: others, place }: DifferenceProps) {
  const there = useSkill(opened.skill.id, place).opened;
  const hunks = useMemo(() => there && compare(linesOf(there.text), linesOf(opened.text)), [there, opened]);
  if (!there || !hunks) return null;
  const words = text.library;
  const names = [...new Set([...opened.files, ...there.files].map(({ path }) => path))].filter((path) => path !== "SKILL.md");
  const fileIn = ({ files }: OpenedSkill, path: string) => files.find((file) => file.path === path);
  const files = names.filter((path) => fileIn(opened, path)?.sum !== fileIn(there, path)?.sum);
  return (
    <div className="flex flex-col gap-3">
      {hunks.length > 0 ? (
        <div className="flex flex-col gap-2">
          <Sides removed={others} added={owner} />
          <Hunks hunks={hunks} />
        </div>
      ) : (
        <p className="text-small text-muted-foreground">{words.noDifference}</p>
      )}
      {files.length > 0 ? (
        <ul className="flex flex-col gap-1 text-small">
          {files.map((path) => {
            const [here, elsewhere] = [fileIn(opened, path), fileIn(there, path)];
            const state = here === undefined ? words.onlyThere : elsewhere === undefined ? words.onlyHere : words.other;
            return (
              <li key={path} className="flex min-w-0 gap-3">
                <span className="min-w-0 font-mono wrap-anywhere">{path}</span>
                <span className="shrink-0 text-muted-foreground">
                  {state}
                  {here === undefined ? null : `, ${sizeText(here.size)}`}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
