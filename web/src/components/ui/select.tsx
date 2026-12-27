import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import { Select as Radix } from "radix-ui";
import { cn } from "@/lib/cn";
import { keepOff } from "@/lib/windows";

export interface Option {
  value: string;
  label: string;
  hint?: string;
}

/** Something else to do from the list, apart from the values. */
interface Action {
  label: string;
  icon: LucideIcon;
  run(): void;
}

/** No option has a line break in its value. */
const ACTION = "\n\n";

interface SelectProps {
  label: string;
  value: string | undefined;
  options: Option[];
  onChange(value: string): void;
  placeholder?: string;
  disabled?: boolean;
  /** For a list that somebody else opens as well. */
  open?: boolean;
  onOpenChange?(open: boolean): void;
  action?: Action;
  className?: string;
}

/** How the choice looks while it is closed. The one of the model has it too, and opens something else. */
export const selectLook = cn(
  "flex h-control w-full min-w-0 items-center gap-2 rounded-lg border bg-background px-3 text-start text-small",
  "transition-colors duration-150 hover:border-input disabled:opacity-60 data-[state=open]:border-input",
);

const line = cn(
  "flex min-h-control cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-small select-none",
  "outline-none data-highlighted:bg-hover data-[state=checked]:font-medium",
);

export function Select({ label, value, options, onChange, placeholder, disabled, open, onOpenChange, action, className }: SelectProps) {
  return (
    <Radix.Root
      open={open}
      onOpenChange={onOpenChange}
      value={value ?? ""}
      onValueChange={(next) => (next === ACTION ? action?.run() : onChange(next))}
      disabled={disabled}
    >
      <Radix.Trigger
        aria-label={label}
        className={cn(selectLook, "data-placeholder:text-muted-foreground", className)}
      >
        <span className="min-w-0 flex-1 truncate">
          <Radix.Value placeholder={placeholder} />
        </span>
        <Radix.Icon asChild>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </Radix.Icon>
      </Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          position="popper"
          sideOffset={6}
          collisionPadding={keepOff(12)}
          className={cn(
            "max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) overflow-hidden",
            "max-w-(--radix-select-content-available-width) rounded-lg border bg-card shadow-soft",
            "data-[state=open]:animate-pop-in",
          )}
        >
          <Radix.Viewport className="p-1">
            {options.map((option) => (
              <Radix.Item key={option.value} value={option.value} className={line}>
                <span className="min-w-0 flex-1">
                  <Radix.ItemText>{option.label}</Radix.ItemText>
                  {option.hint ? (
                    <span className="block text-small font-normal text-muted-foreground">{option.hint}</span>
                  ) : null}
                </span>
                <Radix.ItemIndicator>
                  <Check className="size-4 text-primary-text" />
                </Radix.ItemIndicator>
              </Radix.Item>
            ))}
            {action ? (
              <>
                <Radix.Separator className="mx-1.5 my-1 h-px bg-border" />
                <Radix.Item value={ACTION} className={line}>
                  <action.icon className="size-4 shrink-0 text-muted-foreground" />
                  <Radix.ItemText>{action.label}</Radix.ItemText>
                </Radix.Item>
              </>
            ) : null}
          </Radix.Viewport>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
