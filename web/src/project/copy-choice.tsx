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

interface CopyChoiceProps {
  copies: Tree[];
  /** The folder of a copy. Undefined is the folder of the project. */
  chosen: string | undefined;
  onChoose(folder: string | undefined): void;
}

/** Where the agents will work: in the folder of the project or in a copy with a branch of its own. */
export function CopyChoice({ copies, chosen, onChoose }: CopyChoiceProps) {
  const main = copies.find((tree) => tree.main);
  return (
    <Select
      label={text.trees.one}
      value={chosen ?? main?.path}
      options={copies.map((tree) => ({ value: tree.path, label: branchOf(tree), hint: treeWords(tree) }))}
      onChange={(path) => onChoose(path === main?.path ? undefined : path)}
      className="bg-card px-3.5 text-body md:px-4"
    />
  );
}
