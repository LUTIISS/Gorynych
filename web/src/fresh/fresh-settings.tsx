import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { date } from "@/lib/time";
import { own, VersionPieces } from "./version-pieces";
import { type Version, versions } from "./versions";

/** Everything that every version has brought. The newest lies open, the others open at a press. */
export function FreshSettings() {
  return (
    <ul className="flex flex-col gap-3">
      {versions.map((version, at) => (
        <OneVersion key={version.version} version={version} isOpenAtFirst={at === 0} />
      ))}
    </ul>
  );
}

function OneVersion({ version, isOpenAtFirst }: { version: Version; isOpenAtFirst: boolean }) {
  const now = useNow();
  const [isOpen, setOpen] = useState(isOpenAtFirst);
  const names = version.pieces.map(({ title }) => own(title)).join(". ");
  return (
    <li className="rounded-xl border bg-card">
      <button type="button" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)} className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-start">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2.5">
            <span className="font-semibold tabular-nums">{version.version}</span>
            {version.day ? <span className="text-small text-muted-foreground">{date(`${version.day}T12:00:00`, now)}</span> : null}
          </span>
          {isOpen ? null : <span className="mt-0.5 line-clamp-2 text-small text-soft-foreground">{names}</span>}
        </span>
        <ChevronRight aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-90")} />
      </button>
      {isOpen ? (
        <div className="px-4 pt-1.5 pb-4.5">
          <VersionPieces version={version} />
        </div>
      ) : null}
    </li>
  );
}
