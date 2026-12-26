import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

interface RingedProps extends Omit<ComponentProps<typeof Button>, "children" | "size" | "variant"> {
  label: string;
  icon: LucideIcon;
}

/** Starts or stops something: a small sign in a ring. A bare square next to a name looks like an empty checkbox. */
export function Ringed({ label, icon: Icon, className, ...props }: RingedProps) {
  return (
    <Button variant="ghost" size="icon" aria-label={label} className={cn("rounded-full [&_svg]:size-2.5", className)} {...props}>
      <span className="flex size-6 items-center justify-center rounded-full border border-input">
        <Icon className="fill-current" strokeWidth={0} />
      </span>
    </Button>
  );
}
