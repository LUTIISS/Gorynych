import { useMemo } from "react";
import type { Tree } from "@/api/types";
import { Select } from "@/components/ui/select";
import { branchOf, treeWords } from "@/project/tree-line";
import { trees } from "@/project/shelf";
import { text } from "@/text";

const NONE: Tree[] = [];

const usable = (all: Tree[]) => all.filter(({ gone }) => !gone);

/** Working copies that somebody can work in. It is worth a choice only when there is more than one. */
export function useCopies(projectId: string | undefined): { copies: Tree[]; isKnown: boolean } {
  const { value } = trees.useOne(projectId);
  return useMemo(() => ({ copies: value ? usable(value) : NONE, isKnown: value !== undefined }), [value]);
}

/** No folder is called like this. */
const NEW_ONE = "\n";

interface CopyChoiceProps {
  copies: Tree[];
  /** The folder of a copy. Undefined is the folder of the project. */
  chosen: string | undefined;
  onChoose(folder: string | undefined): void;
  /** One that is not there yet is chosen. Without `onNew` only those that are there can be. */
  isNew?: boolean;
  onNew?(): void;
}

/** Where the agents will work: in the folder of the project or in a copy with a branch of its own, one that is there or a new one. */
export function CopyChoice({ copies, chosen, isNew, onChoose, onNew }: CopyChoiceProps) {
  const main = copies.find((tree) => tree.main);
  const words = text.trees;
  return (
    <Select
      label={words.one}
      value={isNew ? NEW_ONE : (chosen ?? main?.path)}
      options={[
        ...copies.map((tree) => ({ value: tree.path, label: branchOf(tree), hint: treeWords(tree) })),
        ...(onNew ? [{ value: NEW_ONE, label: words.add, hint: words.addHint }] : []),
      ]}
      onChange={(path) => (path === NEW_ONE ? onNew?.() : onChoose(path === main?.path ? undefined : path))}
      className="bg-card px-3.5 text-body md:px-4"
    />
  );
}
