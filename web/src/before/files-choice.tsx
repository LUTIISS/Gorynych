import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import type { FilesBefore } from "@/api/types";
import { Tick } from "@/components/ui/tick";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import { ALL, type Choice, chosenOf, groupsOf, NONE, wholeOf } from "./before";
import { FilesList } from "./files-list";

interface FilesChoiceProps {
  label: string;
  list: FilesBefore;
  choice: Choice;
  onChoose(choice: Choice): void;
  /** Somebody has to look at it once more. */
  isOpenAtFirst?: boolean;
}

/**
 * One tick for all files that a message would take back, in the form where the message is written. It is off until somebody wants it,
 * and with it comes the list: nobody agrees to something that they have not seen.
 */
export function FilesChoice({ label, list, choice, onChoose, isOpenAtFirst = false }: FilesChoiceProps) {
  const [isOpen, setOpen] = useState(isOpenAtFirst);
  const id = useId();
  const chosen = chosenOf(list, choice).length;
  const own = groupsOf(list).own.length;
  const many = text.before.files(chosen || own || list.files.length);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2.5">
        {own + chosen > 0 ? (
          <label className="flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-soft-foreground pointer-coarse:min-h-control">
            <Tick
              on={wholeOf(list, choice)}
              label={label}
              onChange={() => {
                onChoose(chosen > 0 ? NONE : ALL);
                if (chosen === 0) setOpen(true);
              }}
            />
            <span aria-hidden="true">{label}</span>
          </label>
        ) : (
          // Each of them was in the hands of somebody else too, or cannot go back at all. There is no press for all of those.
          <p className="min-w-0 flex-1 py-1.5">{text.said.filesStay}</p>
        )}
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={isOpen ? id : undefined}
          aria-label={`${text.before.list}: ${many}`}
          onClick={() => setOpen(!isOpen)}
          className={cn(
            "-me-1.5 flex min-h-8 shrink-0 items-center gap-1 self-start rounded-md px-1.5 tabular-nums transition-colors duration-150",
            "hover:bg-hover hover:text-foreground pointer-coarse:min-h-control",
          )}
        >
          {many}
          <ChevronDown aria-hidden="true" className={cn("size-4 transition-transform duration-150", isOpen && "rotate-180")} />
        </button>
      </div>
      {isOpen ? (
        <div id={id} className="-mx-2">
          <FilesList list={list} choice={choice} onChoose={onChoose} className="quiet-scrollbar fade-below max-h-files overflow-y-auto pb-6" />
        </div>
      ) : null}
    </div>
  );
}
