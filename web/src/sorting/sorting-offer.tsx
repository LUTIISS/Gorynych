import { FolderInput, X } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { sortingAddress } from "@/lib/windows";
import { showNotice } from "@/state/notice";
import { text } from "@/text";
import { leaveUnsorted, useOffer } from "./shelf";

interface SortingOfferProps {
  projectId: string;
  /** Of the project. */
  name: string;
  /** For the sidebar, where every line counts. */
  dense?: boolean;
}

/** Under the name of a folder full of different things: how many of its chats could be put in their places at once. */
export function SortingOffer({ projectId, name, dense }: SortingOfferProps) {
  const { count } = useOffer(projectId);
  if (count === 0) return null;
  const words = text.sorting;
  const leave = () => {
    leaveUnsorted(projectId);
    showNotice(words.left);
  };
  return (
    <div className="group/offer relative flex min-w-0 items-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground">
      <Link href={sortingAddress(projectId)} className={cn("flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-small", dense ? "min-h-row" : "min-h-control")}>
        <FolderInput aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate tabular-nums">{words.offer(count)}</span>
      </Link>
      <Button
        variant="ghost"
        size="icon"
        aria-label={words.leave(name)}
        title={words.leave(name)}
        onClick={leave}
        className={cn(
          "opacity-0 transition-opacity duration-150 group-hover/offer:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 [&_svg]:size-3.5",
          dense && "size-7 pointer-coarse:size-control",
        )}
      >
        <X />
      </Button>
    </div>
  );
}
