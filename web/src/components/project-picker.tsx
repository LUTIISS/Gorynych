import { Check, ChevronDown, FolderPlus } from "lucide-react";
import { Popover } from "radix-ui";
import { useRef, useState } from "react";
import type { Project } from "@/api/types";
import { Marked } from "@/components/marked";
import { menuPanel } from "@/components/ui/menu";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/cn";
import { TOUCH } from "@/lib/hooks";
import { shortPath } from "@/lib/path";
import { useChoice } from "@/lib/use-choice";
import { keepOff } from "@/lib/windows";
import { marksOf, matches } from "@/lib/words";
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
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        role="combobox"
        aria-haspopup="listbox"
        aria-label={text.newChat.project}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          setOpen(true);
        }}
        className={cn(
          "flex h-control w-full min-w-0 items-center gap-2 rounded-lg border bg-card px-3.5 text-start transition-colors duration-150 md:px-4",
          "hover:border-input data-[state=open]:border-input",
          !chosen && "text-muted-foreground",
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate">{chosen?.name ?? text.newChat.chooseProject}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={panel}
          aria-label={text.newChat.chooseProject}
          align="start"
          sideOffset={6}
          collisionPadding={keepOff(12)}
          onOpenAutoFocus={(event) => {
            // A field takes the focus with the keyboard of the phone. There it is left until the person wants it.
            event.preventDefault();
            const field = panel.current?.querySelector<HTMLElement>("input");
            const list = panel.current?.querySelector<HTMLElement>("[role=listbox]");
            if (field && !matchMedia(TOUCH).matches) field.focus();
            else (list ?? panel.current)?.focus();
          }}
          className={cn(
            menuPanel,
            "flex max-h-[min(var(--radix-popover-content-available-height),28rem)] w-(--radix-popover-trigger-width) min-w-popup flex-col p-0 outline-none",
          )}
        >
          <Choice
            projects={projects}
            chosen={chosen}
            onChoose={(id) => {
              onChoose(id);
              setOpen(false);
            }}
          />
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onAdd();
            }}
            className="flex min-h-control shrink-0 items-center gap-2.5 border-t px-3.5 text-start hover:bg-hover"
          >
            <FolderPlus className="size-4 text-muted-foreground" />
            {text.newChat.addProject}
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Choice({ projects, chosen, onChoose }: Pick<ProjectPickerProps, "projects" | "chosen" | "onChoose">) {
  const [words, setWords] = useState("");
  const found = projects.filter(({ name }) => matches(name, words));
  const start = projects.findIndex(({ id }) => id === chosen?.id);
  const choice = useChoice(found.length, (place) => onChoose(found[place]!.id), Math.max(0, start));
  const { role: _role, ...led } = choice.field;
  const searching = projects.length > FEW;

  return (
    <>
      {searching ? (
        <div className="shrink-0 border-b">
          <SearchField
            bare
            label={text.projects.find}
            value={words}
            onChange={(next) => {
              setWords(next);
              choice.reset();
            }}
            {...choice.field}
          />
        </div>
      ) : null}
      {found.length === 0 ? (
        <p role="status" className="px-3.5 py-4 text-muted-foreground">
          {text.projects.nothing}
        </p>
      ) : null}
      <ul
        {...choice.list}
        aria-label={text.projects.title}
        // Without a field the list leads itself.
        {...(searching ? { tabIndex: -1 } : { tabIndex: 0, ...led, "aria-expanded": undefined, "aria-autocomplete": undefined })}
        className="scroller quiet-scrollbar min-h-0 flex-1 p-1 outline-none"
      >
        {found.map((project, place) => (
          <li
            key={project.id}
            {...choice.option(place)}
            aria-selected={project.id === chosen?.id}
            onClick={() => onChoose(project.id)}
            className={cn(
              "flex min-h-control cursor-default items-center gap-2.5 rounded-md px-2.5 py-1.5",
              choice.active === place && "bg-hover",
            )}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={cn("truncate", project.id === chosen?.id && "font-medium")}>
                <Marked text={project.name} marks={marksOf(project.name, words)} />
              </span>
              <span className="truncate font-mono text-muted-foreground">{shortPath(project.path)}</span>
            </span>
            {project.id === chosen?.id ? <Check aria-hidden="true" className="size-4 shrink-0 text-primary-text" /> : null}
          </li>
        ))}
      </ul>
    </>
  );
}
