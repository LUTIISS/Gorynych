import { ChevronDown } from "lucide-react";
import { Popover } from "radix-ui";
import { Fragment, type ReactNode, useRef, useState } from "react";
import { menuPanel } from "@/components/ui/menu";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/cn";
import { TOUCH } from "@/lib/hooks";
import { useChoice } from "@/lib/use-choice";
import { keepOff } from "@/lib/windows";
import { matches } from "@/lib/words";

interface PickerProps {
  /** What is chosen here, for those who listen. */
  label: string;
  /** What the panel is called. */
  title: string;
  /** What stands in the button: the one that is chosen, or what to do. */
  shown: ReactNode;
  isEmpty: boolean;
  className?: string;
  /** Is there only while it is open. */
  children(close: () => void): ReactNode;
}

/** A button that looks like a field, and under it a panel with a list that can be searched. */
export function Picker({ label, title, shown, isEmpty, className, children }: PickerProps) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        role="combobox"
        aria-haspopup="listbox"
        aria-label={label}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          setOpen(true);
        }}
        className={cn(
          "flex h-control w-full min-w-0 items-center gap-2 rounded-lg border bg-card px-3.5 text-start transition-colors duration-150 md:px-4",
          "hover:border-input data-[state=open]:border-input",
          isEmpty && "text-muted-foreground",
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate">{shown}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={panel}
          aria-label={title}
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
          {children(() => setOpen(false))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

interface PickListProps<T> {
  label: string;
  items: readonly T[];
  idOf(item: T): string;
  /** What it is found by. */
  wordsOf(item: T): string;
  chosen: string | undefined;
  /** What the field is called. Without it there is none: what is read at a glance needs no search. */
  find?: string;
  nothing: string;
  /** Stands over the first item of those that belong together. */
  groupOf?(item: T): string | undefined;
  onChoose(item: T): void;
  children(item: T, words: string, isChosen: boolean): ReactNode;
}

export function PickList<T>(props: PickListProps<T>) {
  const { label, items, idOf, wordsOf, chosen, find, nothing, groupOf, onChoose, children } = props;
  const [words, setWords] = useState("");
  const found = items.filter((item) => matches(wordsOf(item), words));
  const start = items.findIndex((item) => idOf(item) === chosen);
  const choice = useChoice(found.length, (place) => onChoose(found[place]!), Math.max(0, start));
  const { role: _role, ...led } = choice.field;
  return (
    <>
      {find ? (
        <div className="shrink-0 border-b">
          <SearchField
            bare
            label={find}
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
          {nothing}
        </p>
      ) : null}
      <ul
        {...choice.list}
        aria-label={label}
        // Without a field the list leads itself.
        {...(find ? { tabIndex: -1 } : { tabIndex: 0, ...led, "aria-expanded": undefined, "aria-autocomplete": undefined })}
        className="scroller quiet-scrollbar min-h-0 flex-1 p-1 outline-none"
      >
        {found.map((item, place) => {
          const id = idOf(item);
          const group = groupOf?.(item);
          const isFirst = group !== undefined && (place === 0 || groupOf?.(found[place - 1]!) !== group);
          return (
            <Fragment key={id}>
              {isFirst ? (
                <li role="presentation" className="px-2.5 pt-2.5 pb-1 text-label font-medium tracking-label text-muted-foreground uppercase first:pt-1.5">
                  {group}
                </li>
              ) : null}
              <li
                {...choice.option(place)}
                aria-selected={id === chosen}
                onClick={() => onChoose(item)}
                className={cn(
                  "flex min-h-control cursor-default items-center gap-2.5 rounded-md px-2.5 py-1.5",
                  choice.active === place && "bg-hover",
                )}
              >
                {children(item, words, id === chosen)}
              </li>
            </Fragment>
          );
        })}
      </ul>
    </>
  );
}
