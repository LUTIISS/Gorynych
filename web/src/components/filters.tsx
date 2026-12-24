import { Check, Funnel, X } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { type ComponentProps, type ReactNode, useId, useRef, useState } from "react";
import type { Account, Project, Provider } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { menuItem, menuLine, menuPanel } from "@/components/ui/menu";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/cn";
import { useMedia, WIDE } from "@/lib/hooks";
import { accountName } from "@/lib/names";
import { byKeyboard } from "@/lib/opener";
import { keepOff } from "@/lib/windows";
import { providerNames, text } from "@/text";

export interface FilterOption {
  id: string;
  label: string;
  /** The mark of a program, before the label. */
  mark?: ReactNode;
  on: boolean;
  press(): void;
  /** What stands beside the search because of this one. A press there does the same as a press on the option. */
  chip?: string;
}

export interface FilterGroup {
  label: string;
  options: FilterOption[];
  /** One of them is always on, as with an order. Otherwise there may be none. */
  isOne?: boolean;
}

type Choice = Pick<FilterOption, "id" | "label" | "mark">;
type Change = (id: string | undefined) => void;

/** One of these or none: another press on the chosen one takes it back. Where there is only one, there is nothing to choose. */
export function pick(label: string, chosen: string | undefined, choices: Choice[], onChange: Change): FilterGroup {
  const options = choices.map((choice): FilterOption => {
    const on = choice.id === chosen;
    return { ...choice, on, press: () => onChange(on ? undefined : choice.id), chip: on ? choice.label : undefined };
  });
  return { label, options: options.length > 1 || chosen !== undefined ? options : [] };
}

const markOf = (provider: Provider) => <ProviderMark provider={provider} className="size-3.5" />;
const programs = Object.keys(providerNames) as Provider[];

export const pickProgram = (chosen: string | undefined, onChange: Change) =>
  pick(text.library.program, chosen, programs.map((id) => ({ id, label: providerNames[id], mark: markOf(id) })), onChange);

export const pickAccount = (accounts: Account[], chosen: string | undefined, onChange: Change) =>
  pick(
    text.chats.account,
    chosen,
    accounts.map((account) => ({ id: account.id, label: accountName(account), mark: markOf(account.provider) })),
    onChange,
  );

/** Comes last: there may be many of them. */
export const pickProject = (projects: Project[], chosen: string | undefined, onChange: Change) =>
  pick(text.chats.project, chosen, projects.map(({ id, name }) => ({ id, label: name })), onChange);

export interface FilterField {
  /** What can be typed there: it is the name of the field and stands in it. */
  find: string;
  words: string;
  onWords(words: string): void;
}

interface FilterProps {
  groups: FilterGroup[];
  field: FilterField;
  className?: string;
}

/**
 * Finding in a list: a field for words, and behind the funnel all there is to choose, in whole words. Only what is chosen
 * takes room, under the field or beside it, and the field and the funnel stay where they are.
 */
export function FilterBar({ groups, field, className }: FilterProps) {
  return (
    <div role="search" aria-label={text.chats.filters} className={cn("@container", className)}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
        <div className="flex min-w-0 basis-full gap-1.5 @lg:basis-80">
          <SearchField label={field.find} value={field.words} onChange={field.onWords} className="flex-1" />
          <FilterButton groups={groups} />
        </div>
        <FilterChips groups={groups} field={field} className="@lg:min-h-control @lg:flex-1" />
      </div>
    </div>
  );
}

/**
 * The funnel: a menu where there is room beside it, a sheet on a phone. With `field` the page has no room for the field, and it
 * comes together with the choices.
 */
export function FilterButton({ groups, field, className }: Omit<FilterProps, "field"> & { field?: FilterField }) {
  const wide = useMedia(WIDE);
  const [isOpen, setOpen] = useState(false);
  const id = useId();
  const shown = groups.filter(({ options }) => options.length > 0);
  const isNarrowed = shown.some(({ options }) => options.some(({ chip }) => chip)) || Boolean(field?.words.trim());
  const button = (more: ComponentProps<"button"> = {}) => (
    <Button
      variant="ghost"
      size="icon"
      data-funnel
      aria-label={text.chats.filters}
      title={text.chats.filters}
      className={cn(
        "data-[state=open]:bg-hover data-[state=open]:text-foreground [&_svg]:size-4 pointer-coarse:[&_svg]:size-5",
        isNarrowed && "bg-raised text-foreground data-[state=open]:bg-raised",
        className,
      )}
      {...more}
    >
      <Funnel />
    </Button>
  );
  if (wide) return <FilterMenu groups={shown}>{button()}</FilterMenu>;
  return (
    <>
      {button({ "aria-haspopup": "dialog", "aria-expanded": isOpen, onClick: () => setOpen(true) })}
      <Dialog open={isOpen} onClose={() => setOpen(false)} title={text.chats.filters}>
        {field ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setOpen(false);
            }}
            className="pb-2"
          >
            <SearchField label={field.find} value={field.words} onChange={field.onWords} />
          </form>
        ) : null}
        {shown.map(({ label, options }, place) => (
          <div
            key={label}
            role="group"
            aria-labelledby={`${id}${place}`}
            className="-mx-2.5 border-t py-2 first:border-t-0"
          >
            <GroupName id={`${id}${place}`}>{label}</GroupName>
            {options.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={option.on}
                onClick={() => {
                  setOpen(false);
                  option.press();
                }}
                className={cn(menuItem, "w-full py-1.5 text-start hover:bg-hover")}
              >
                <Words {...option} />
              </button>
            ))}
          </div>
        ))}
      </Dialog>
    </>
  );
}

function FilterMenu({ groups, children }: { groups: FilterGroup[]; children: ReactNode }) {
  const id = useId();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{children}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} collisionPadding={keepOff(8)} className={cn(menuPanel, "w-64")}>
          {groups.map(({ label, options, isOne }, place) => (
            <DropdownMenu.Group key={label} aria-labelledby={`${id}${place}`}>
              {place > 0 ? <DropdownMenu.Separator className={menuLine} /> : null}
              <GroupName id={`${id}${place}`}>{label}</GroupName>
              {options.map((option) => (
                <DropdownMenu.Item
                  key={option.id}
                  role={isOne ? "menuitemradio" : "menuitemcheckbox"}
                  aria-checked={option.on}
                  onSelect={option.press}
                  className={cn(menuItem, "py-1.5")}
                >
                  <Words {...option} />
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Group>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function GroupName({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="px-2.5 pt-1.5 pb-1 text-label text-muted-foreground">
      {children}
    </p>
  );
}

function Words({ label, mark, on }: FilterOption) {
  return (
    <>
      {mark}
      <span className={cn("min-w-0 flex-1 wrap-anywhere", on && "font-medium")}>{label}</span>
      <Check aria-hidden="true" className={cn("text-primary-text", !on && "invisible")} />
    </>
  );
}

/** Two are taken away as quickly as with one button more, and it would need a line of its own in a narrow list. */
const MANY = 3;

/**
 * What the list is narrowed by. A press takes it away again, and of many one button takes away everything, the words as well.
 * `withWords`: the field is out of sight, so what was typed stands here like the rest.
 */
export function FilterChips({ groups, field, withWords, className }: FilterProps & { withWords?: boolean }) {
  const list = useRef<HTMLUListElement>(null);
  const typed = field.words.trim();
  const words: FilterOption = {
    id: "words",
    label: typed,
    on: true,
    chip: text.chats.typed(typed),
    press: () => field.onWords(""),
  };
  // A project may have the same id as a program.
  const picked = groups.flatMap(({ label, options }) =>
    options.filter(({ chip }) => chip).map((option) => ({ ...option, id: `${label} ${option.id}` })),
  );
  const all = typed ? [...picked, words] : picked;
  const chosen = withWords ? all : picked;
  if (chosen.length === 0) return null;

  const take = (options: FilterOption[], place: number) => {
    for (const { press } of options) press();
    if (!byKeyboard()) return;
    // The focus goes to the next one, and from the last one back to where they come from.
    setTimeout(() => {
      const left = [...(list.current?.querySelectorAll("button") ?? [])];
      (left[place] ?? left.at(-1) ?? document.querySelector<HTMLElement>("[data-funnel]"))?.focus();
    });
  };

  return (
    <ul
      ref={list}
      aria-label={text.chats.chosen}
      className={cn("flex min-w-0 flex-wrap items-center gap-1.5 pointer-coarse:gap-y-0", className)}
    >
      {chosen.map((option, place) => (
        <li key={option.id} className="flex min-w-0">
          <button
            type="button"
            aria-label={text.chats.takeBack(option.chip!)}
            onClick={() => take([option], place)}
            className="group/chip flex min-w-0 items-center rounded-full text-start pointer-coarse:min-h-control"
          >
            <span
              className={cn(
                "flex min-w-0 items-center gap-1.5 rounded-full border bg-raised py-1 ps-3 pe-2 text-small",
                "transition-colors duration-150 group-hover/chip:border-input",
              )}
            >
              {option.mark}
              <span className="min-w-0 wrap-anywhere">{option.chip}</span>
              <X aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground group-hover/chip:text-foreground" />
            </span>
          </button>
        </li>
      ))}
      {all.length >= MANY ? (
        <li>
          <Button
            variant="ghost"
            size="compact"
            onClick={() => take(all, 0)}
            className="h-7 rounded-full px-2.5 font-normal pointer-coarse:h-control"
          >
            {text.chats.reset}
          </Button>
        </li>
      ) : null}
    </ul>
  );
}
