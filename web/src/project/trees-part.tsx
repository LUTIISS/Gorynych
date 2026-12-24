import { GitBranch, GitBranchPlus, MessageSquarePlus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { addTree, removeTree } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Tree } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Pill } from "@/components/ui/pill";
import { useNow } from "@/lib/hooks";
import { shortPath } from "@/lib/path";
import { shortAgo } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { Coming } from "@/overview/at-hand";
import { usePlace } from "@/overview/context";
import { useBeginChat } from "@/project/begin-chat";
import { ChatChip } from "@/project/chat-chip";
import { Part } from "@/project/part";
import { trees, useTrees } from "@/project/shelf";
import { branchOf, treeWords, useChatsIn, useTreeMenu } from "@/project/tree-line";
import { WideRow } from "@/project/wide-row";
import { hideNotice, showNotice } from "@/state/notice";
import { text } from "@/text";

/** Working copies of a project: how far each is, who works there, and new ones. */
export function TreesPart() {
  const { project } = usePlace();
  const { value, isLoading, problem, again } = useTrees(project.id);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Tree>();
  // The words stay while the question fades away.
  const [asked, setAsked] = useState<Tree>();
  const isSlow = useSlow(value === undefined && isLoading);
  const now = useNow();
  const words = text.trees;
  const isRepository = value !== undefined && value.length > 0;

  return (
    <Part
      title={words.title}
      side={
        isRepository ? (
          <Button variant="ghost" size="compact" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <GitBranchPlus />
            {words.add}
          </Button>
        ) : undefined
      }
    >
      {adding ? <Add onDone={() => setAdding(false)} /> : null}
      <div className="px-4 py-2">
        {value === undefined && isSlow ? <Coming /> : null}
        {value === undefined && problem !== undefined ? (
          <div className="flex items-center gap-2 text-small">
            <p role="alert" className="min-w-0 flex-1 py-1 text-soft-foreground">
              {words.failed(problem)}
            </p>
            <Button variant="ghost" size="compact" onClick={again}>
              {text.common.retry}
            </Button>
          </div>
        ) : null}
        {value?.length === 0 ? <p className="py-1 text-small text-muted-foreground">{words.none}</p> : null}
        {isRepository ? (
          <ul aria-label={words.title}>
            {value.map((tree) => (
              <TreeRow
                key={tree.path}
                tree={tree}
                now={now}
                onRemove={() => {
                  setAsked(tree);
                  setRemoving(tree);
                }}
              />
            ))}
          </ul>
        ) : null}
      </div>
      <Confirm
        open={removing !== undefined}
        onClose={() => setRemoving(undefined)}
        title={asked ? words.removeTitle(branchOf(asked)) : ""}
        text={asked?.gone ? words.removeGoneText : words.removeText}
        action={words.remove}
        onConfirm={async () => {
          if (!asked) return;
          await removeTree(project.id, asked.path);
          trees.change(project.id, (all) => all.filter(({ path }) => path !== asked.path));
        }}
      />
    </Part>
  );
}

function TreeRow({ tree, now, onRemove }: { tree: Tree; now: number; onRemove(): void }) {
  const { project } = usePlace();
  const begin = useBeginChat();
  const chats = useChatsIn(tree);
  const words = text.trees;
  const { main, gone, subject, at, path } = tree;
  const newChat = {
    label: words.newChat,
    about: branchOf(tree),
    icon: MessageSquarePlus,
    run: () => begin({ projectId: project.id, folder: main ? undefined : path }),
  };
  const remove = main ? [] : [[{ label: words.remove, icon: Trash2, run: onRemove, danger: true }]];
  return (
    <WideRow
      mark={<GitBranch aria-hidden="true" className="text-muted-foreground" />}
      title={<span title={shortPath(path)}>{branchOf(tree)}</span>}
      beside={main ? <Pill className="self-center px-2 py-0 font-normal">{words.isMain}</Pill> : undefined}
      time={at ? { at, words: shortAgo(at, now) } : undefined}
      tool={gone ? undefined : newChat}
      menu={{ label: words.actions(branchOf(tree)), groups: [...useTreeMenu(tree), ...remove] }}
    >
      <p className="text-small text-muted-foreground tabular-nums">{treeWords({ ...tree, main: false })}</p>
      {subject ? <p className="truncate text-small text-muted-foreground">{subject}</p> : null}
      {/* In the folder of the project are all the others, and there the list of chats is the place to look */}
      {!main && chats.length > 0 ? (
        <ul aria-label={words.worksHere} className="mt-1.5 flex flex-wrap gap-1.5">
          {chats.map((chat) => (
            <li key={chat.id} className="flex min-w-0 max-w-72">
              <ChatChip chat={chat} />
            </li>
          ))}
        </ul>
      ) : null}
    </WideRow>
  );
}

function Add({ onDone }: { onDone(): void }) {
  const { project } = usePlace();
  const begin = useBeginChat();
  const [branch, setBranch] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const words = text.trees;

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!branch.trim() || busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const tree = await addTree(project.id, branch.trim());
      trees.change(project.id, (all) => [...all.filter(({ path }) => path !== tree.path), tree]);
      const goOn = () => {
        hideNotice();
        begin({ projectId: project.id, folder: tree.path });
      };
      showNotice(words.created(branchOf(tree)), { label: words.newChat, run: goOn });
      onDone();
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={create} className="flex items-start gap-2 border-b bg-sunken px-4 py-3">
      <Field
        label={words.branch}
        hint={words.branchHint(`${shortPath(project.path)}-trees`)}
        problem={problem}
        value={branch}
        autoFocus
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        onChange={(event) => {
          setBranch(event.target.value);
          setProblem(undefined);
        }}
        onKeyDown={(event) => event.key === "Escape" && onDone()}
        className="flex-1"
      />
      {/* On one line with the field, below its name */}
      <Button
        type="submit"
        variant="primary"
        disabled={busy || !branch.trim()}
        className="mt-[calc(var(--text-small--line-height)+0.375rem)]"
      >
        {busy ? words.creating : words.create}
      </Button>
    </form>
  );
}
