import { Check, FolderPlus } from "lucide-react";
import type { Project } from "@/api/types";
import { Marked } from "@/components/marked";
import { Picker, PickList } from "@/components/picker";
import { cn } from "@/lib/cn";
import { shortPath } from "@/lib/path";
import { marksOf } from "@/lib/words";
import { text } from "@/text";

/** Up to here a list is read at a glance, and a field would only stand in the way. */
export const FEW = 7;

interface ProjectPickerProps {
  /** In the order to show them in. */
  projects: Project[];
  chosen: Project | undefined;
  onChoose(id: string): void;
  onAdd(): void;
  className?: string;
}

export function ProjectPicker({ projects, chosen, onChoose, onAdd, className }: ProjectPickerProps) {
  const words = text.newChat;
  return (
    <Picker
      label={words.project}
      title={words.chooseProject}
      shown={chosen?.name ?? words.chooseProject}
      isEmpty={!chosen}
      className={className}
    >
      {(close) => (
        <>
          <PickList
            label={text.projects.title}
            items={projects}
            idOf={({ id }) => id}
            wordsOf={({ name }) => name}
            chosen={chosen?.id}
            find={projects.length > FEW ? text.projects.find : undefined}
            nothing={text.projects.nothing}
            onChoose={({ id }) => {
              onChoose(id);
              close();
            }}
          >
            {({ name, path }, looked, isChosen) => (
              <>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={cn("truncate", isChosen && "font-medium")}>
                    <Marked text={name} marks={marksOf(name, looked)} />
                  </span>
                  <span className="truncate font-mono text-muted-foreground">{shortPath(path)}</span>
                </span>
                {isChosen ? <Check aria-hidden="true" className="size-4 shrink-0 text-primary-text" /> : null}
              </>
            )}
          </PickList>
          <button
            type="button"
            onClick={() => {
              close();
              onAdd();
            }}
            className="flex min-h-control shrink-0 items-center gap-2.5 border-t px-3.5 text-start hover:bg-hover"
          >
            <FolderPlus className="size-4 text-muted-foreground" />
            {words.addProject}
          </button>
        </>
      )}
    </Picker>
  );
}
