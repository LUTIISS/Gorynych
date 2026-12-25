import { ShieldCheck, SquareTerminal, Unplug } from "lucide-react";
import { cn } from "@/lib/cn";
import { text } from "@/text";

/**
 * What a connected phone can do on the Mac, what protects that, and what to do when it is lost. The same words before a link is made, on the
 * phone, and where the way from outside is opened.
 */
export function FullAccess({ className }: { className?: string }) {
  const words = text.fullAccess;
  const all = [
    { Icon: SquareTerminal, words: words.can },
    { Icon: ShieldCheck, words: words.guards },
    { Icon: Unplug, words: words.lost },
  ];
  return (
    <ul className={cn("flex flex-col gap-3 text-small text-soft-foreground", className)}>
      {all.map(({ Icon, words }) => (
        <li key={words} className="flex gap-3">
          <span aria-hidden="true" className="flex h-[1lh] shrink-0 items-center">
            <Icon className="size-4 text-muted-foreground" />
          </span>
          <span className="min-w-0 text-pretty">{words}</span>
        </li>
      ))}
    </ul>
  );
}
