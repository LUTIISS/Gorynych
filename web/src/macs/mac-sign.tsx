import { Laptop, MoonStar, TriangleAlert } from "lucide-react";
import type { OtherMac } from "@/api/types";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { howWords } from "@/macs/words";

interface MacSignProps {
  mac: OtherMac;
  className?: string;
}

/** Behind the name of a project that lives on another Mac: which one, and whether one gets through to it. */
export function MacSign({ mac, className }: MacSignProps) {
  const now = useNow();
  const isHere = mac.state === "here";
  const Icon = isHere ? Laptop : mac.opened ? TriangleAlert : MoonStar;
  return (
    <span title={`${mac.name}: ${howWords(mac, now)}`} className={cn("flex min-w-0 shrink-[2] items-center gap-1 text-label font-normal text-muted-foreground", className)}>
      <Icon aria-hidden="true" className="size-3 shrink-0" />
      <span className="truncate">{mac.name}</span>
      {isHere ? null : <span className="sr-only">{howWords(mac, now)}</span>}
    </span>
  );
}
