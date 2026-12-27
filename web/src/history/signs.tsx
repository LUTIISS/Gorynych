import { Cloud, FolderGit2, GitBranch, type LucideIcon, Tag } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { shortPath } from "@/lib/path";
import { taskColors } from "@/project/task-line";
import { stateOf } from "@/project/tasks";
import { useOpenTask } from "@/task/open";
import { text } from "@/text";
import type { Sign } from "./rows";

const icons: Record<Sign["kind"], LucideIcon> = { branch: GitBranch, remote: Cloud, tag: Tag, copy: FolderGit2 };

/** No higher than the line of words that it stands in. */
const chip = "-my-px inline-flex h-5 min-w-0 max-w-full items-center gap-1 rounded-sm border px-1.5 text-label font-medium [&_svg]:size-3 [&_svg]:shrink-0";

interface SignsProps {
  signs: readonly Sign[];
  /** The folder of the project. */
  own?: string;
  /** Of the line that they stand on. */
  color: string;
  /** The rest is only counted. */
  most?: number;
  /** Only the names, where there is hardly room for the words beside them. */
  isShort?: boolean;
}

/** What leads to a commit: branches, the folders in which they lie, what is asked with them, and marks. */
export function Signs({ signs, own, color, most = signs.length, isShort = false }: SignsProps) {
  const rest = signs.slice(most);
  return (
    <>
      {signs.slice(0, most).map((sign) => (
        <SignChip key={`${sign.kind} ${sign.name}`} sign={sign} isOwn={own !== undefined && sign.tree?.path === own} color={color} isShort={isShort} />
      ))}
      {rest.length > 0 ? (
        <Tip label={rest.map(({ name }) => name).join(", ")}>
          <span className={cn(chip, "shrink-0 text-muted-foreground")}>{text.history.more(rest.length)}</span>
        </Tip>
      ) : null}
    </>
  );
}

function about({ kind, name, tree, isThere }: Sign, isOwn: boolean): { label: string; more?: string } {
  const words = text.history;
  const label = kind === "copy" ? words.copy(name) : words[kind](name);
  if (tree) return { label, more: isOwn ? words.isOwn : words.liesIn(shortPath(tree.path)) };
  return { label, more: isThere ? words.isThere : undefined };
}

function SignChip({ sign, isOwn, color, isShort }: { sign: Sign; isOwn: boolean; color: string; isShort: boolean }) {
  const { kind, name, tree, isThere, pull } = sign;
  const Icon = tree ? FolderGit2 : icons[kind];
  const words = about(sign, isOwn);
  return (
    <>
      <Tip {...words}>
        <span
          style={{ "--lane": color } as CSSProperties}
          className={cn(
            chip,
            kind === "tag" ? "text-muted-foreground" : "border-(--lane)/45 [&_svg]:text-(--lane)",
            isOwn && "bg-(--lane)/12",
            isShort && "max-w-28",
          )}
        >
          <Icon aria-hidden="true" />
          <span className="sr-only">{`${words.label}${words.more ? `. ${words.more}` : ""}`}</span>
          <span aria-hidden="true" className="truncate">
            {name}
          </span>
          {isThere && !isShort ? <Cloud aria-hidden="true" className="opacity-70" /> : null}
        </span>
      </Tip>
      {pull && !isShort ? <PullLink pull={pull} /> : null}
    </>
  );
}

function PullLink({ pull }: { pull: NonNullable<Sign["pull"]> }): ReactNode {
  const open = useOpenTask();
  return (
    <Tip label={pull.title} more={text.tasks.states[stateOf(pull)]}>
      <a
        {...open(pull.url)}
        aria-label={text.history.pull(pull.number, pull.title)}
        className="group/pull relative flex shrink-0 items-center justify-center pointer-coarse:-my-3.25 pointer-coarse:h-control pointer-coarse:min-w-control"
      >
        <span className={cn(chip, "tabular-nums group-hover/pull:border-input group-hover/pull:underline", taskColors[stateOf(pull)] ?? "text-muted-foreground")}>
          #{pull.number}
        </span>
      </a>
    </Tip>
  );
}
