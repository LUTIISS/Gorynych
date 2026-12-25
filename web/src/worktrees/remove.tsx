import { useEffect, useState } from "react";
import type { Worktrees, Worktree } from "@/api/types";
import { Confirm } from "@/components/ui/dialog";
import { sizeText } from "@/lib/size";
import { usePlace } from "@/overview/context";
import { branchOf, useChatsAt } from "@/project/tree-line";
import { text } from "@/text";
import { named } from "./named";
import { useAskToSave } from "./save";
import { remove, removeAll, useWorktreesOf } from "./shelf";
import { weightOf } from "./standing";

/** What is only looked at while the question stands. It stays while the question fades away. */
function useLast<T>(value: T | undefined): T | undefined {
  const [last, setLast] = useState(value);
  useEffect(() => {
    if (value !== undefined) setLast(value);
  }, [value]);
  return value ?? last;
}

const plainName = (way: string) => way.replace(/\/$/, "");

/** git refuses to let go of what is in no commit, and commits without a branch would be gone. */
export const isTooEarly = ({ changed, adrift }: Worktree) => changed > 0 || adrift === true;

/** Everything that somebody should know before a copy goes, by name. */
function wordsAbout(said: Worktrees | undefined, copy: Worktree | undefined, chats: number): string {
  const words = text.worktrees;
  if (!copy) return said ? "" : words.looking;
  if (copy.gone) return text.trees.removeGoneText;
  if (isTooEarly(copy)) {
    const { files = [], changed, commits = [] } = copy;
    return `${changed > 0 ? words.uncommitted(named(files, changed)) : words.adrift(named(commits.map(words.quote), copy.alone ?? 0))}.`;
  }
  const { size, alone = 0, unknown = [] } = copy;
  return [
    words.goes(size === undefined ? undefined : sizeText(size)),
    copy.branch ? words.branchStays(copy.branch) : undefined,
    alone > 0 && said?.server ? words.aloneStays(alone) : undefined,
    unknown.length > 0 ? words.lost(unknown.map(plainName).join(", ")) : undefined,
    chats > 0 ? words.chatsStay(chats) : undefined,
  ]
    .filter(Boolean)
    .join(" ");
}

interface RemoveCopyProps {
  /** The folder of the copy. Without it nobody asks. */
  path: string | undefined;
  branch: string | undefined;
  onClose(): void;
}

/** The question about one copy. What would be lost with it is said by name before anybody agrees, and what has to be saved is saved first. */
export function RemoveCopy({ path, branch, onClose }: RemoveCopyProps) {
  const { project } = usePlace();
  const asked = useLast(path);
  const name = useLast(branch);
  const { value, problem } = useWorktreesOf(project.id, path !== undefined);
  const copy = value?.copies.find((one) => one.path === asked);
  const chats = useChatsAt(copy?.path);
  const askToSave = useAskToSave();
  const words = text.worktrees;
  const isEarly = copy !== undefined && isTooEarly(copy);
  return (
    <Confirm
      open={path !== undefined}
      onClose={onClose}
      title={isEarly ? words.tooEarly(name ?? "") : text.trees.removeTitle(name ?? "")}
      text={value === undefined && problem !== undefined ? problem : wordsAbout(value, copy, chats.length)}
      action={isEarly ? words.askToSave : text.trees.remove}
      isReady={copy !== undefined}
      isMild={isEarly}
      onConfirm={async () => {
        if (!copy) return;
        if (isEarly) askToSave(copy, value!, chats);
        else await remove(project.id, copy);
      }}
    />
  );
}

interface RemoveAllProps {
  all: readonly Worktree[] | undefined;
  onClose(): void;
}

/** The question about all that may go. It is one, because nothing of them would be lost. */
export function RemoveAll({ all, onClose }: RemoveAllProps) {
  const { project } = usePlace();
  const asked = useLast(all) ?? [];
  const weight = weightOf(asked);
  const words = text.worktrees;
  return (
    <Confirm
      open={all !== undefined}
      onClose={onClose}
      title={words.removeAllTitle(asked.length)}
      text={[
        weight > 0 ? words.frees(sizeText(weight)) : undefined,
        words.allStays,
        words.allNames(asked.map(branchOf).join(", ")),
      ]
        .filter(Boolean)
        .join(" ")}
      action={words.remove}
      onConfirm={async () => {
        // The question has been answered, and what happens now is seen in the list.
        void removeAll(project.id, asked);
      }}
    />
  );
}
