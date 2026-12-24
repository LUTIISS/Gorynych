import { Link } from "wouter";
import type { KeptVersion, OpenedSkill } from "@/api/types";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { shortPath } from "@/lib/path";
import { moment } from "@/lib/time";
import { Count } from "@/library/changes";
import { skillAddress } from "@/library/where";
import { text } from "@/text";

/** Who has made it: the person, somebody outside, or a return to an older one. */
export function whoOf({ by, note }: KeptVersion, now: number): string {
  if (by === "restore") return text.library.cameBack(note ? moment(note, now) : "");
  return text.library.by[by];
}

/** The folder of a copy without its own name: "~/.agents/skills". */
export const folderOf = (place: string) => shortPath(place).replace(/\/[^/]+$/, "");

interface HistoryProps {
  opened: OpenedSkill;
  /** The version whose changes are shown right now. */
  shown?: string;
  /** What the list has found stays in the address. */
  search: string;
}

/** Every version there was, the newest first. A press shows what was changed in it. */
export function History({ opened: { skill, version: newest, versions }, shown, search }: HistoryProps) {
  const now = useNow();
  return (
    <ol className="flex flex-col gap-0.5">
      {versions.map((version) => {
        const { id, at, by, note, place, added, removed } = version;
        const isShown = id === shown;
        return (
          <li key={id}>
            <Link
              href={`${isShown ? skillAddress(skill.id) : skillAddress(skill.id, "version", id)}${search}`}
              state={{ fromList: true }}
              aria-current={isShown ? "true" : undefined}
              className={cn(
                "flex min-w-0 flex-col rounded-lg px-2.5 py-2 text-small transition-colors duration-150 hover:bg-hover",
                isShown && "bg-selected hover:bg-selected",
              )}
            >
              <span className="flex items-baseline gap-2">
                <span
                  title={by === "outside" ? text.library.outsideHint : undefined}
                  className="min-w-0 flex-1 font-medium"
                >
                  {whoOf(version, now)}
                </span>
                <Count added={added} removed={removed} />
              </span>
              <span className="flex gap-3 text-muted-foreground">
                <time dateTime={at} className="tabular-nums">
                  {moment(at, now)}
                </time>
                {id === newest && !skill.gone ? <span>{text.library.isNow}</span> : null}
              </span>
              {note && by !== "restore" ? <span className="line-clamp-3 text-soft-foreground">{note}</span> : null}
              {place ? <span className="truncate text-muted-foreground">{text.library.copyIn(folderOf(place))}</span> : null}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
