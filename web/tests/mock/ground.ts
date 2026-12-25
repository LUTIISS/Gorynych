import type { FileState, Finds, FolderItem, Folders, FoundFile, Hand } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

/** What the pretend Mac and its git know of a file beside what is in it. */
export interface Lying {
  state?: FileState;
  from?: string;
  /** git was told to leave it out. */
  quiet?: boolean;
  secret?: boolean;
  by?: Hand;
}

const small = (words: string) => words.toLowerCase().replaceAll("ё", "е");

/**
 * The folder of a project as a tree (crates/core/src/folder.rs). What lies there are the files that a test has put on the desk of the
 * pretend Mac, and here stands what else is known of them.
 */
export class Ground {
  private readonly known = new Map<string, Lying>();
  /** Projects without git. */
  readonly withoutGit = new Set<string>();
  /** For so many questions git has no answer yet. */
  waits = 0;
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  /** `path`: the whole of it. A folder that git leaves out is quiet with everything in it. */
  say(path: string, about: Lying) {
    this.known.set(path, { ...this.known.get(path), ...about });
  }

  private top(projectId: string, at: string | null | undefined): string {
    const project = this.core.state.projects.find(({ id }) => id === projectId);
    const trees = this.core.above.trees[projectId] ?? [];
    if (!project) throw new Refusal(word("Такого проекта нет", "There is no such project"));
    if (at && at !== project.path && !trees.some(({ path }) => path === at)) {
      throw new Refusal(word("Такой рабочей копии у проекта нет", "The project has no such working copy"));
    }
    return at || project.path;
  }

  /** Everything below a folder, each by its way from there. */
  private below(top: string): { way: string; about: Lying; kind: FolderItem["kind"]; size?: number }[] {
    const all = [...this.core.papers.all(), ...[...this.known].filter(([, { state }]) => state === "gone").map(([path]) => [path, { kind: "code" as const }] as const)];
    return all
      .filter(([path]) => path.startsWith(`${top}/`))
      .map(([path, { kind, ...rest }]) => {
        const folders = path.split("/").map((_, at, parts) => parts.slice(0, at + 1).join("/"));
        const isQuiet = folders.some((one) => this.known.get(one)?.quiet);
        return { way: path.slice(top.length + 1), kind, size: "size" in rest ? rest.size : undefined, about: { ...this.known.get(path), ...(isQuiet && { quiet: true }) } };
      });
  }

  private folders(projectId: string, { at, open, known }: { at?: string; open: string[]; known?: string }): Folders {
    const top = this.top(projectId, at);
    const files = this.below(top);
    const folders: NonNullable<Folders["folders"]> = {};
    for (const folder of ["", ...open]) {
      const start = folder ? `${folder}/` : "";
      const items = new Map<string, FolderItem>();
      for (const { way, kind, size, about } of files) {
        if (!way.startsWith(start)) continue;
        const [name = "", ...deeper] = way.slice(start.length).split("/");
        const { from: _from, ...own } = about;
        if (deeper.length === 0) items.set(name, { name, kind, ...(kind !== "folder" && { size: size ?? 1200 }), ...own });
        else {
          const holds = (items.get(name)?.holds ?? 0) + (about.state ? 1 : 0);
          items.set(name, { name, kind: "folder", ...(holds > 0 && { holds }), ...(about.quiet && { quiet: true }) });
        }
      }
      if (folder && items.size === 0) continue;
      const order = (one: FolderItem) => `${one.kind === "folder" ? 0 : 1}`;
      const all = [...items.values()].toSorted((a, b) => order(a).localeCompare(order(b)) || a.name.localeCompare(b.name, "ru", { numeric: true }));
      folders[folder] = { items: all.slice(0, 1000), ...(all.length > 1000 && { more: all.length - 1000 }) };
    }
    const changed = this.withoutGit.has(projectId) ? undefined : files.filter(({ about }) => about.state).length;
    const version = `${Buffer.from(JSON.stringify([folders, changed])).toString("base64").length}-${JSON.stringify(folders).split("").reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7)}`;
    const waits = this.waits > 0;
    if (waits) this.waits -= 1;
    return { at: top, version, ...(version !== known && { folders }), changed, ...(waits && { waits }) };
  }

  answer(method: string, projectId: string, what: string, asked: URLSearchParams, body: any): Folders | Finds {
    if (`${method} ${what}` === "POST ") return this.folders(projectId, body);
    const files = this.below(this.top(projectId, asked.get("at")));
    const found = ({ way, kind, about: { quiet: _quiet, ...about } }: (typeof files)[number]): FoundFile => ({ way, kind, ...about });
    if (what === "changed") {
      const at = (file: FoundFile) => file.by?.at ?? "";
      return { files: files.filter(({ about }) => about.state).map(found).toSorted((a, b) => at(b).localeCompare(at(a)) || a.way.localeCompare(b.way)) };
    }
    const words = small(asked.get("q") ?? "").split(/\s+/).filter(Boolean);
    const fits = files.filter(({ way, about }) => !about.quiet && words.length > 0 && words.every((one) => small(way).includes(one)));
    return { files: fits.slice(0, 100).map(found), ...(fits.length > 100 && { more: fits.length - 100 }) };
  }
}
