import { Check, ChevronDown } from "lucide-react";
import { Select as Radix } from "radix-ui";
import { cn } from "@/lib/cn";
import { keepOff } from "@/lib/windows";

export interface Option {
  value: string;
  label: string;
  hint?: string;
}

interface SelectProps {
  label: string;
  value: string | undefined;
  options: Option[];
  onChange(value: string): void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function Select({ label, value, options, onChange, placeholder, disabled, className }: SelectProps) {
  return (
    <Radix.Root value={value ?? ""} onValueChange={onChange} disabled={disabled}>
      <Radix.Trigger
        aria-label={label}
        className={cn(
          "flex h-control w-full min-w-0 items-center gap-2 rounded-lg border bg-background px-3 text-start text-small",
          "transition-colors duration-150 hover:border-input disabled:opacity-60 data-[state=open]:border-input",
          "data-placeholder:text-muted-foreground",
          className,
        )}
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
              <Radix.Item
                key={option.value}
                value={option.value}
                className={cn(
                  "flex min-h-control cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-small select-none",
                  "outline-none data-highlighted:bg-hover data-[state=checked]:font-medium",
                )}
              >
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
          </Radix.Viewport>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
