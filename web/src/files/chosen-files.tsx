import { File, RotateCw, TriangleAlert, X } from "lucide-react";
import { type ReactNode, type RefObject, useRef } from "react";
import { Ring } from "@/components/ring";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { byKeyboard } from "@/lib/opener";
import { text } from "@/text";
import { FileWords } from "./file-words";
import { pictureAddress } from "./own";
import type { Files } from "./use-files";
import type { Chosen } from "./way";

interface ChosenFilesProps {
  files: Files;
  /** The id of the field. When nothing is left here, the keyboard goes on there. */
  field: string;
}

/** What goes with the message, over its words: how far each file has come, and what to do with one that has not. */
export function ChosenFiles({ files: { files, refused, takeBack, again, close }, field }: ChosenFilesProps) {
  const row = useRef<HTMLUListElement>(null);
  const failed = files.filter(({ state }) => state === "failed");
  const remove = ({ key }: Chosen) => {
    // The button goes with its file, and whoever has pressed it with a key would have to begin at the top of the page.
    if (byKeyboard()) (neighbour(row, key) ?? document.getElementById(field))?.focus();
    takeBack(key);
  };
  return (
    <>
      <span role="status" className="sr-only">
        {files.length > 0 ? text.files.count(files.length) : null}
      </span>
      {files.length > 0 || refused ? (
        <div className="flex flex-col gap-1.5 px-1.5 pt-1">
          {files.length > 0 ? (
            <ul
              ref={row}
              aria-label={text.files.chosen}
              className="no-scrollbar fade-aside flex gap-2 overflow-x-auto overscroll-x-contain ps-2 pt-2 pointer-coarse:pt-4 md:ps-2.5"
            >
              {files.map((file) => (
                <li key={file.key} data-file={file.key} className="relative flex shrink-0">
                  <Face file={file} onAgain={() => again(file.key)} />
                  <TakeBack name={file.name} onPress={() => remove(file)} />
                </li>
              ))}
            </ul>
          ) : null}
          {failed.length > 0 ? (
            <Word
              words={text.files.failed(failed.length, failed[0]!.problem ?? "")}
              className="text-danger"
              onPress={() => again()}
            >
              <RotateCw />
              {text.files.again}
            </Word>
          ) : null}
          {refused ? (
            <Word words={refused} className="text-soft-foreground" onPress={close}>
              {text.files.refused.close}
            </Word>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

interface WordProps {
  words: string;
  className: string;
  onPress(): void;
  /** What stands on its button. */
  children: ReactNode;
}

/** What is wrong, and what can be done about it. */
function Word({ words, className, onPress, children }: WordProps) {
  return (
    <div className="flex items-center gap-2 ps-2 text-small md:ps-2.5">
      <p role="alert" className={cn("min-w-0 flex-1 wrap-anywhere", className)}>
        {words}
      </p>
      <Button variant="ghost" size="compact" onClick={onPress}>
        {children}
      </Button>
    </div>
  );
}

function neighbour(row: RefObject<HTMLUListElement | null>, key: string) {
  const own = row.current?.querySelector(`[data-file="${key}"]`);
  return (own?.nextElementSibling ?? own?.previousElementSibling)?.querySelector<HTMLElement>("[data-take-back]");
}

/** A picture is a square of itself, anything else a line about it. */
function Face({ file, onAgain }: { file: Chosen; onAgain(): void }) {
  const { name, size, kind, state, there } = file;
  const look = file.look ?? (there?.picture && pictureAddress(there));
  const mark = <Mark file={file} />;
  return (
    <span
      title={name}
      className={cn(
        "relative flex h-14 items-center overflow-hidden rounded-lg border bg-raised",
        kind === "picture" ? "w-14 justify-center" : "max-w-60 gap-2.5 ps-3 pe-4",
        state === "failed" && "border-danger-mark",
      )}
    >
      {kind === "picture" ? (
        <>
          {look ? (
            <img
              src={look}
              alt={name}
              className={cn("absolute size-full object-cover", state !== "there" && "opacity-45")}
            />
          ) : null}
          {state === "there" ? null : <span className="relative flex rounded-full bg-card p-1">{mark}</span>}
        </>
      ) : (
        <>
          {mark}
          <FileWords name={name} size={size} />
        </>
      )}
      {state === "failed" ? (
        <button
          type="button"
          aria-label={text.files.againOne(name)}
          onClick={onAgain}
          className="absolute inset-0 rounded-lg -outline-offset-2"
        />
      ) : null}
    </span>
  );
}

/** How far it has come. */
export function Mark({ file: { name, state, share } }: { file: Chosen }) {
  if (state === "failed") return <TriangleAlert aria-hidden="true" className="size-5 shrink-0 text-danger" />;
  if (state === "there") return <File aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />;
  // The last part of the way is the answer of the Mac.
  const percent = Math.round(share * 95);
  return (
    <span role="progressbar" aria-label={name} aria-valuenow={percent} className="flex shrink-0 text-foreground">
      <Ring percent={percent} width={4} className="size-5" />
    </span>
  );
}

/** Sits on the corner. A finger may press beside it, where nothing else is. */
function TakeBack({ name, onPress }: { name: string; onPress(): void }) {
  return (
    <button
      type="button"
      data-take-back
      aria-label={text.files.takeBack(name)}
      title={text.files.takeBack(name)}
      onClick={onPress}
      className="absolute -end-2 -top-2 flex size-6 items-center justify-center rounded-full pointer-coarse:-end-4 pointer-coarse:-top-4 pointer-coarse:size-control"
    >
      <span className="flex size-5 items-center justify-center rounded-full border border-card bg-foreground text-background">
        <X className="size-3" strokeWidth={2.5} />
      </span>
    </button>
  );
}
