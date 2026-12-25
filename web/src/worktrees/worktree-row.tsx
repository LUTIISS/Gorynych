import { FileDiff, GitCommitHorizontal, LoaderCircle, type LucideIcon, MessageSquare, MessageSquarePlus, PackageX, PanelLeft, Trash2 } from "lucide-react";
import { Link } from "wouter";
import type { Worktrees, Worktree } from "@/api/types";
import { Pill } from "@/components/ui/pill";
import { working } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { shortPath } from "@/lib/path";
import { sizeText } from "@/lib/size";
import { shortAgo } from "@/lib/time";
import { usePlace } from "@/overview/context";
import { useBeginChat } from "@/project/begin-chat";
import { ChatChip } from "@/project/chat-chip";
import { chip, chipToPress } from "@/project/part";
import { branchOf, treeWords, useTreeMenu } from "@/project/tree-line";
import { WideRow } from "@/project/wide-row";
import { text } from "@/text";
import { named } from "./named";
import { useAskToSave } from "./save";
import { isUnsaved, type Placed, type Standing } from "./standing";
import { useShowFiles } from "./show-files";

const knots: Record<Standing, string> = {
  working: "bg-primary",
  unsaved: "bg-warning-mark",
  free: "border-2 border-input bg-card",
};

/** Where a copy hangs on the main branch. The folder of the project sits on it. */
function Knot({ standing }: { standing?: Standing }) {
  if (!standing) return <span className="relative size-3 rounded-full bg-foreground" />;
  return (
    <span className="relative flex">
      <span aria-hidden="true" className="absolute end-1 bottom-1 h-7 w-6.5 rounded-es-xl border-s-2 border-b-2 border-border" />
      <span className={cn("relative size-2.5 rounded-full", knots[standing])} />
    </span>
  );
}

interface WorktreeRowProps {
  placed: Placed;
  /** Missing for the folder of the project. */
  standing?: Standing;
  said: Worktrees;
  now: number;
  /** The project itself lies there. */
  isOwn: boolean;
  /** It is being removed at this moment. */
  isGoing?: boolean;
  onRemove?(): void;
}

/** A folder in which the project lies: its branch, how far it is, who works there, and what of it is nowhere else. */
export function WorktreeRow({ placed: { copy, chats }, standing, said, now, isOwn, isGoing = false, onRemove }: WorktreeRowProps) {
  const { project } = usePlace();
  const begin = useBeginChat();
  const show = useShowFiles();
  const askToSave = useAskToSave();
  const name = branchOf(copy);
  const { main, gone, path, size, subject } = copy;
  const at = copy.touched ?? copy.at;
  // Its last commit stands among those that are nowhere else.
  const isNamed = standing === "unsaved" && (copy.alone ?? 0) > 0;
  const words = text.worktrees;
  const [own = [], ...rest] = useTreeMenu(copy);
  const files = gone ? [] : [{ label: words.showFiles, icon: PanelLeft, run: () => show(isOwn ? undefined : path) }];
  const removes = onRemove && !isGoing ? [[{ label: text.trees.remove, icon: Trash2, run: onRemove, danger: true }]] : [];
  const newChat = {
    label: text.trees.newChat,
    about: name,
    icon: MessageSquarePlus,
    run: () => begin({ projectId: project.id, folder: isOwn ? undefined : path }),
  };
  const removing = onRemove && { label: text.trees.remove, about: name, icon: Trash2, run: onRemove };
  return (
    <WideRow
      mark={<Knot standing={standing} />}
      title={
        gone ? (
          name
        ) : (
          <button
            type="button"
            title={words.showFiles}
            onClick={() => show(isOwn ? undefined : path)}
            className="-my-3.25 rounded-sm py-3.25 text-start hover:underline pointer-coarse:min-w-control"
          >
            {name}
          </button>
        )
      }
      beside={
        <>
          {main || isOwn ? <Pill className="self-center px-2 py-0 font-normal">{isOwn ? words.isMain : text.trees.isMain}</Pill> : null}
          {isGoing ? (
            <span role="status" className="ms-auto flex items-center gap-1.5 self-center whitespace-nowrap text-muted-foreground">
              <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
              {words.isGoing}
            </span>
          ) : (
            // One under another, so that the largest and the oldest are seen at a glance.
            <span className="ms-auto flex shrink-0 gap-2 text-end text-label whitespace-nowrap text-muted-foreground tabular-nums">
              {size === undefined ? null : <span>{sizeText(size)}</span>}
              {at ? (
                <time dateTime={at} className="sm:w-14">
                  {shortAgo(at, now)}
                </time>
              ) : null}
            </span>
          )}
        </>
      }
      tool={isGoing || gone ? undefined : standing === "free" && removing ? removing : newChat}
      menu={{ label: text.trees.actions(name), groups: [[...files, ...own], ...rest, ...removes] }}
    >
      <p className="truncate text-small text-muted-foreground" title={shortPath(path)}>
        {shortPath(path)}
      </p>
      <p className="text-small text-soft-foreground tabular-nums">{stateWords(copy, said, standing === "unsaved")}</p>
      {subject && !gone && standing !== "free" && !isNamed ? <p className="truncate text-small text-muted-foreground">{subject}</p> : null}
      {standing === "unsaved" ? (
        <Unsaved copy={copy} said={said} onAsk={() => askToSave(copy, said, chats)} />
      ) : null}
      {chats.length > 0 ? (
        <ul aria-label={text.trees.worksHere} className="mt-1.5 flex flex-wrap gap-1.5">
          {/* In the folder of the project are most of them, so there only those who work at this moment stand by their names */}
          {(isOwn ? chats.filter((chat) => working(chat).length > 0) : chats).map((chat) => (
            <li key={chat.id} className="flex min-w-0 max-w-72">
              <ChatChip chat={chat} />
            </li>
          ))}
          {isOwn ? (
            <li className="flex min-w-0">
              <Link href={`/chats?project=${encodeURIComponent(project.id)}`} aria-label={text.projects.chatsOf(chats.length, project.name)} className={chipToPress}>
                <span className={chip}>
                  <MessageSquare aria-hidden="true" />
                  {text.projects.chats(chats.length)}
                </span>
              </Link>
            </li>
          ) : null}
        </ul>
      ) : null}
    </WideRow>
  );
}

/**
 * How far it is from being done with, in words. The folder of the project is compared with the server, all others with the main branch.
 * `isTold`: what is nowhere else stands below by its names.
 */
function stateWords(copy: Worktree, { main = "", server }: Worktrees, isTold: boolean): string {
  const { changed, fromMain, merged, alone = 0, gone } = copy;
  const words = text.worktrees;
  if (gone || copy.main || !fromMain) return treeWords({ ...copy, main: false });
  const [ahead, behind] = fromMain;
  return [
    merged ? words.merged(main) : ahead === 0 ? words.empty : undefined,
    !merged && ahead + behind > 0 ? words.apart(ahead, behind, main) : undefined,
    isTold ? undefined : changed > 0 ? text.trees.changed(changed) : isUnsaved(copy) ? undefined : text.trees.clean,
    !isTold && server && alone > 0 && !merged ? words.onlyHere(alone) : undefined,
  ]
    .filter(Boolean)
    .join(", ");
}

/** What of a copy is nowhere else, by name, and somebody who can save it. */
function Unsaved({ copy, said, onAsk }: { copy: Worktree; said: Worktrees; onAsk(): void }) {
  const { files = [], changed, commits = [], alone = 0, unknown = [], adrift } = copy;
  const words = text.worktrees;
  const quoted = commits.map(words.quote);
  return (
    <div className="mt-2 flex flex-col items-start gap-2.5 rounded-lg bg-sunken px-3 py-2.5 text-small text-soft-foreground">
      <ul aria-label={words.nowhereElse} className="flex min-w-0 flex-col gap-1.5">
        {changed > 0 ? <Line icon={FileDiff}>{words.uncommitted(named(files, changed))}</Line> : null}
        {alone > 0 ? (
          <Line icon={GitCommitHorizontal}>
            {adrift ? words.adrift(named(quoted, alone)) : said.server ? words.unpushed(named(quoted, alone)) : words.unmerged(said.main ?? "", named(quoted, alone))}
          </Line>
        ) : null}
        {unknown.length > 0 ? <Line icon={PackageX}>{words.unknown(named(unknown, unknown.length))}</Line> : null}
      </ul>
      {changed > 0 || alone > 0 ? (
        <button
          type="button"
          onClick={onAsk}
          className="flex items-center rounded-sm font-medium text-primary-text hover:underline pointer-coarse:-my-3 pointer-coarse:min-h-control"
        >
          {words.askToSave}
        </button>
      ) : null}
    </div>
  );
}

function Line({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <li className="flex min-w-0 gap-2">
      <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-warning" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </li>
  );
}
