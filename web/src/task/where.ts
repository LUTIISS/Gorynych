import type { Project, Task, Tree } from "@/api/types";

/** The setting: every task gets a working copy of its own. */
export const COPIES = "copyForTasks";

/**
 * Where work on a task goes on: in the working copy that belongs to it, or else in the project of its repository. A working copy may stand on
 * the list as a project of its own, and then that one is meant.
 */
export function placeOfTask({ projectId, trees }: Task, projects: readonly Project[]): { projectId?: string; folder?: string } {
  const own = projects.find(({ id, path }) => id === projectId && trees.includes(path)) ?? projects.find(({ path }) => trees.includes(path));
  return own ? { projectId: own.id } : { projectId, folder: trees[0] };
}

const LATIN: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p",
  р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};
const LONGEST = 40;

/** What most of the branches here begin with, like `feature/`. One alone is no custom. */
function custom(copies: readonly Tree[]): string {
  const counts = new Map<string, number>();
  for (const { branch } of copies) {
    const begins = branch?.slice(0, branch.indexOf("/") + 1);
    if (begins) counts.set(begins, (counts.get(begins) ?? 0) + 1);
  }
  const [most, times] = [...counts].toSorted(([, a], [, b]) => b - a)[0] ?? ["", 0];
  return times > 1 ? most : "";
}

/** A name for the branch of a task: its number, by which the app knows it again, and the first words of its title. */
export function branchFor({ number, title }: Pick<Task, "number" | "title">, copies: readonly Tree[]): string {
  const letters = title.toLowerCase().replace(/[а-яё]/g, (letter) => LATIN[letter] ?? "");
  const words = letters.normalize("NFKD").replace(/[̀-ͯ'’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
  let name = `${number}`;
  for (const word of words) {
    if (name.length + 1 + word.length > LONGEST) break;
    name += `-${word}`;
  }
  // A preposition at the end leads nowhere.
  return custom(copies) + name.replace(/-[a-z]$/, "");
}
