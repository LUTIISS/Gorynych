import type { Change, Changes, ChangeStep, Mending } from "../../src/api/types.ts";
import { compare } from "../../src/library/difference.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

/** An edit as an agent makes it: the whole file afterwards, and what it says before it. Without a member it was the person. */
export interface EditOnDisk {
  by?: number;
  why?: string;
  now: string;
  /** It says nothing about it: a command, somebody else. */
  isSecretly?: boolean;
}

interface OnDisk {
  old: string;
  now: string;
  /** By whom each line of now has come, and which lines of old somebody has taken away. */
  added: Map<string, number>;
  removed: Map<string, number>;
  steps: ChangeStep[];
  version: number;
  more: Partial<Change>;
}

const linesOf = (text: string) => (text === "" ? [] : text.replace(/\n$/, "").split("\n"));

/**
 * The folders in which the agents of the pretended Mac work, as crates/core/src/changes.rs tells of them. A test writes files, and
 * the edits become events of the chat.
 */
export class Edited {
  private readonly disk = new Map<string, Map<string, OnDisk>>();
  readonly noGit = new Set<string>();
  private readonly core: MockCore;
  private count = 0;

  constructor(core: MockCore) {
    this.core = core;
  }

  private folderOf(chatId: string) {
    const { projectId, folder } = this.core.chat(chatId);
    return folder ?? this.core.state.projects.find(({ id }) => id === projectId)!.path;
  }

  private filesOf(chatId: string) {
    const files = this.disk.get(chatId) ?? new Map<string, OnDisk>();
    this.disk.set(chatId, files);
    return files;
  }

  /** The file as it was before the chat, and one edit after another. `at`: by default they are told as they happen. */
  edit(chatId: string, name: string, old: string, edits: EditOnDisk[], more: Partial<Change> = {}, isQuiet = false) {
    const files = this.filesOf(chatId);
    const file: OnDisk = files.get(name) ?? { old, now: old, added: new Map(), removed: new Map(), steps: [], version: 0, more };
    files.set(name, file);
    for (const { by, why, now, isSecretly } of edits) {
      const hunks = compare(file.now, now).flat();
      const memberId = by === undefined ? undefined : this.core.chat(chatId).members[by]!.id;
      const keep = isQuiet ? this.core.keep.bind(this.core) : this.core.store.bind(this.core);
      let step: ChangeStep | undefined;
      if (!isSecretly) {
        const said = why === undefined ? undefined : keep(chatId, { kind: "answer", text: why }, memberId);
        const detail = [`${this.folderOf(chatId)}/${name}`, "", ...hunks.filter(({ kind }) => kind !== "same").map(({ kind, text }) => `${kind === "added" ? "+" : "-"} ${text}`)];
        const event = keep(chatId, { kind: "tool", id: `edit-${this.count}`, name: old === "" ? word("Новый файл", "New file") : word("Правка", "Edit"), title: name, detail: detail.join("\n"), failed: false }, memberId);
        step = { seq: event.seq, memberId, at: event.at, why: said && { seq: said.seq, text: why! } };
        file.steps.push(step);
      }
      for (const { kind, text } of hunks) if (step && kind !== "same") file[kind].set(text, file.steps.length - 1);
      this.count += 1;
      Object.assign(file, { now, version: this.count });
    }
  }

  /** Written past the chat, as an editor does it. */
  write(chatId: string, name: string, now: string) {
    this.edit(chatId, name, this.filesOf(chatId).get(name)?.old ?? "", [{ now, isSecretly: true }]);
  }

  /** As if nobody had changed anything yet. */
  clear(chatId: string) {
    this.disk.delete(chatId);
  }

  textOf = (chatId: string, name: string) => this.filesOf(chatId).get(name)?.now;

  private change(chatId: string, name: string, { old, now, added, removed, steps, version, more }: OnDisk): Change {
    const path = `${this.folderOf(chatId)}/${name}`;
    const [before, after] = [linesOf(old), linesOf(now)];
    const isNew = old === "";
    const hunks = isNew ? [after.map((text) => ({ kind: "added" as const, text }))] : compare(before.join("\n"), after.join("\n"));
    let [row, column] = [0, 0];
    const places = hunks.map((hunk) => {
      const [first] = hunk;
      if (!isNew) {
        // Up to where the hunk begins both sides are the same.
        const length = Math.max(0, hunk.filter(({ kind }) => kind !== "added").length);
        const start = before.findIndex((_, at) => at >= row && hunk.filter(({ kind }) => kind !== "added").every(({ text }, by) => before[at + by] === text) && at + length <= before.length);
        column += start - row;
        row = start;
      }
      const place = { old: isNew ? 0 : row + 1, now: column + 1, lines: [] as Change["places"][number]["lines"] };
      void first;
      for (const { kind, text } of hunk) {
        const by = kind === "same" ? undefined : (kind === "added" ? added : removed).get(text);
        place.lines.push([kind === "same" ? " " : kind === "added" ? "+" : "-", text, by ?? null]);
        if (kind !== "added") row += 1;
        if (kind !== "removed") column += 1;
      }
      return place;
    });
    const all = hunks.flat();
    const said = this.core.events.flatMap(({ chatId: of, seq, memberId, at, body }) => {
      if (of !== chatId || (body.kind !== "answer" && body.kind !== "user")) return [];
      const [, line, to] = new RegExp(`${name.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}:(\\d+)(?:-(\\d+))?`).exec(body.text) ?? [];
      const block = body.text.split(/\n{2,}|\n(?=\d+\. )/).find((one) => one.includes(`${name}:`)) ?? "";
      const words = block.split("\n").filter((one) => !one.startsWith("> ") && !/^\S+:\d+(-\d+)?$/.test(one));
      return line ? [{ seq, memberId, at, line: Number(line), to: to ? Number(to) : undefined, text: words.join("\n").replace(/^\d+\. /, "") }] : [];
    });
    return {
      path,
      name,
      kind: "code",
      state: isNew ? "new" : undefined,
      added: all.filter(({ kind }) => kind === "added").length,
      removed: all.filter(({ kind }) => kind === "removed").length,
      version: `v${version}`,
      steps,
      places,
      said,
      ...more,
    };
  }

  changes(chatId: string, path?: string): Changes {
    if (this.noGit.has(chatId)) return { noGit: true, files: [] };
    const files = [...this.filesOf(chatId)]
      .filter(([, { old, now, more }]) => old !== now || more.but)
      .map(([name, file]) => this.change(chatId, name, file))
      .filter((file) => path === undefined || file.path === path)
      // Asked for alone it is told as a whole.
      .map((file) => (path !== undefined && file.but === "large" ? { ...file, but: undefined } : file.but ? { ...file, places: [] } : file));
    const first = ({ steps }: Change) => steps[0]?.seq ?? Number.POSITIVE_INFINITY;
    return { files: files.toSorted((a, b) => (first(a) === first(b) ? 0 : first(a) - first(b))) };
  }

  mend(chatId: string, { path, version, from, to, lines }: Mending) {
    const name = path.slice(this.folderOf(chatId).length + 1);
    const file = this.filesOf(chatId).get(name);
    if (!file) throw new Refusal("not_named", 422, "not_named");
    if (`v${file.version}` !== version) throw new Refusal(word("Файл успел измениться", "The file has changed meanwhile"), 409, "changed");
    const before = linesOf(file.now);
    const was = before.splice(from - 1, to - from + 1, ...lines);
    this.edit(chatId, name, file.old, [{ now: `${before.join("\n")}\n` }]);
    return { version: `v${file.version}`, was };
  }
}
