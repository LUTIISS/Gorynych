import { type ReactNode, useEffect, useRef } from "react";
import { TickSign } from "@/components/ui/tick";
import { cn } from "@/lib/cn";
import { type Choosing, press, reach, type Where } from "./state";

interface ChoiceRowProps {
  where: Where;
  choosing: Choosing;
  chatId: string;
  className?: string;
  children: ReactNode;
}

/** Instead of the way to a chat, while many of them are being chosen: the whole line is one large tick. */
export function ChoiceRow({ where, choosing: { ids, last }, chatId, className, children }: ChoiceRowProps) {
  const button = useRef<HTMLButtonElement>(null);
  const isOn = ids.includes(chatId);
  // It was begun from the menu of this chat, and the button of that menu is gone.
  const isFirst = useRef(ids.length === 1 && last === chatId);
  useEffect(() => {
    if (isFirst.current) button.current?.focus({ preventScroll: true });
  }, []);
  return (
    <button
      ref={button}
      type="button"
      role="checkbox"
      aria-checked={isOn}
      onClick={(event) => (event.shiftKey ? reach(where, event.currentTarget, chatId) : press(where, [chatId], chatId))}
      className={cn("cursor-pointer text-start", isOn && "bg-primary-tint", className)}
    >
      <span className="flex h-(--text-small--line-height) items-center">
        <TickSign on={isOn} className="group-hover/row:border-muted-foreground" />
      </span>
      {children}
    </button>
  );
}

/** A chat of another Mac keeps its place in the list meanwhile. What is done with many at once is done on the Mac where they live. */
export function Bystander({ className, children }: Pick<ChoiceRowProps, "className" | "children">) {
  return (
    <div className={cn("opacity-50", className)}>
      <span className="invisible flex h-(--text-small--line-height) items-center">
        <TickSign on={false} />
      </span>
      {children}
    </div>
  );
}
