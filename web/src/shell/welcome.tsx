import { SkeletonRows } from "@/components/states";
import { useCopies } from "@/copies/copies";
import { COPIES_ANSWERED, CopiesWelcome } from "@/copies/copies-welcome";
import { onThisMac } from "@/lib/link";
import { BringWelcome } from "@/sessions/bring/bring-welcome";
import { useData } from "@/state/data";
import { useSetting, yes } from "@/state/settings";

/** Somebody has just come. What they have from before need not be left behind: first the copies, then the terminal. */
export function Welcome({ className }: { className?: string }) {
  const isEmpty = useData(({ chats, bringing }) => chats.length === 0 && bringing === undefined);
  return isEmpty ? <FromBefore className={className} /> : null;
}

function FromBefore({ className }: { className?: string }) {
  const { copies, problem } = useCopies();
  const isAnswered = useSetting(COPIES_ANSWERED, yes);
  if (!copies && problem === undefined) {
    return (
      <div className={className}>
        <SkeletonRows count={1} className="h-36 rounded-xl" />
      </div>
    );
  }
  // Only on the Mac itself something can be brought back.
  if (copies && copies.list.length > 0 && !isAnswered && onThisMac()) return <CopiesWelcome copies={copies} className={className} />;
  return <BringWelcome className={className} />;
}
