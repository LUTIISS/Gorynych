import { type ReactNode, useId } from "react";
import type { FileBefore, FilesBefore } from "@/api/types";
import { TickSign } from "@/components/ui/tick";
import { cn } from "@/lib/cn";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import { type Choice, chosenToo, fateOf, groupsOf, isChosen } from "./before";

interface FilesListProps {
  list: FilesBefore;
  choice: Choice;
  onChoose(choice: Choice): void;
  className?: string;
}

/** Every file with what becomes of it. Whatever somebody else has touched as well stands apart, and is ticked only by hand. */
export function FilesList({ list, choice, onChoose, className }: FilesListProps) {
  const { own, others, closed } = groupsOf(list);
  const words = text.before;
  const rows = (files: readonly FileBefore[]) =>
    files.map((file) => (
      <Row key={file.name} file={file} isOn={isChosen(choice, file)} onChoose={(isWanted) => onChoose(chosenToo(choice, file, isWanted))} />
    ));
  const feet = [
    own.some(({ byCommand }) => byCommand) ? words.byCommand : undefined,
    list.others ? words.beside(list.others) : undefined,
    list.commits ? words.commits(list.commits) : undefined,
  ].filter((foot) => foot !== undefined);
  return (
    <div className={cn("flex flex-col gap-3 text-small", className)}>
      {own.length > 0 ? <ul aria-label={words.list}>{rows(own)}</ul> : null}
      {others.length > 0 ? <Group title={words.others}>{rows(others)}</Group> : null}
      {closed.length > 0 ? (
        <Group title={words.closed}>
          {closed.map((file) => (
            <li key={file.name} className="flex min-h-8 flex-col justify-center py-1 ps-8.5 pe-2">
              <Name file={file} className="text-muted-foreground" />
            </li>
          ))}
        </Group>
      ) : null}
      {feet.length > 0 ? (
        <div className="flex flex-col gap-1 px-2 text-muted-foreground">
          {feet.map((foot) => (
            <p key={foot}>{foot}</p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="flex flex-col gap-0.5">
      <h3 id={id} className="px-2 font-medium text-soft-foreground">
        {title}
      </h3>
      <ul aria-labelledby={id}>{children}</ul>
    </section>
  );
}

/** The whole line is one large tick. */
function Row({ file, isOn, onChoose }: { file: FileBefore; isOn: boolean; onChoose(isOn: boolean): void }) {
  return (
    <li>
      <label
        className={cn(
          "relative flex min-h-8 cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 transition-colors duration-150 hover:bg-hover",
          "has-focus-visible:outline-2 has-focus-visible:outline-ring pointer-coarse:min-h-control pointer-coarse:py-3",
        )}
      >
        <input
          type="checkbox"
          checked={isOn}
          onChange={(event) => onChoose(event.target.checked)}
          className="absolute inset-0 cursor-pointer appearance-none rounded-[inherit] outline-none"
        />
        <TickSign on={isOn} className="mt-0.5" />
        <Name file={file} />
      </label>
    </li>
  );
}

function Name({ file, className }: { file: FileBefore; className?: string }) {
  const { name } = usePeople();
  const fate = fateOf(file, name);
  return (
    <span className={cn("min-w-0 flex-1", className)}>
      <span className={cn("font-mono wrap-anywhere", !file.but && "text-foreground")}>{file.name}</span>{" "}
      {/* A word stands beside the name, a sentence under it */}
      {fate ? <span className={cn("text-muted-foreground", file.ours || file.but ? "ps-1" : "block")}>{fate}</span> : null}
    </span>
  );
}
