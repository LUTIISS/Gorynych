import { createHash } from "node:crypto";
import type { Kept, KeptVersion, Library, OldVersion, OpenedSkill, Provider, SkillPage } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

/** By their paths. What has a zero in it is a picture. */
export type Files = Record<string, string>;

interface Spot {
  path: string;
  programs: Provider[];
  files: Files;
}

interface Version extends KeptVersion {
  files: Files;
}

export interface Book {
  id: string;
  folder: string;
  projectId?: string;
  spots: Spot[];
  /** The oldest first. */
  versions: Version[];
  command?: boolean;
  /** Where it lay when it was deleted. */
  gone?: Spot[];
}

const MAIN = "SKILL.md";
const HOME = "/Users/me";
/** Which programs read which folder of the person, as in crates/core/src/library.rs. */
const shelves: [string, Provider[]][] = [
  ["/.claude/skills", ["claude"]],
  ["/.agents/skills", ["codex", "antigravity"]],
  ["/.codex/skills", ["codex"]],
  ["/.gemini/config/skills", ["antigravity"]],
];

const sumOf = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

const same = (a: Files, b: Files) => {
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  return names.every((name) => a[name] === b[name]);
};

/** A row for every line: how it was on the left and how it is on the right. Written in the plainest way there is. */
function pairs(old: string[], now: string[]): { sign: " " | "+" | "-"; line: string }[] {
  const lengths = Array.from({ length: old.length + 1 }, () => new Array<number>(now.length + 1).fill(0));
  for (let a = old.length - 1; a >= 0; a -= 1) {
    for (let b = now.length - 1; b >= 0; b -= 1) {
      lengths[a]![b] = old[a] === now[b] ? lengths[a + 1]![b + 1]! + 1 : Math.max(lengths[a + 1]![b]!, lengths[a]![b + 1]!);
    }
  }
  const rows: { sign: " " | "+" | "-"; line: string }[] = [];
  let [a, b] = [0, 0];
  while (a < old.length || b < now.length) {
    if (a < old.length && b < now.length && old[a] === now[b]) {
      rows.push({ sign: " ", line: old[a]! });
      a += 1;
      b += 1;
    } else if (b >= now.length || (a < old.length && lengths[a + 1]![b]! >= lengths[a]![b + 1]!)) rows.push({ sign: "-", line: old[a++]! });
    else rows.push({ sign: "+", line: now[b++]! });
  }
  return rows;
}

const linesOf = (text: string | undefined) => (text === undefined ? [] : text.replace(/\n$/, "").split("\n"));

/** As `git diff` prints it, with three lines around every change. */
function printed(before: Files, now: Files): { changes: string; added: number; removed: number } {
  const names = [...new Set([...Object.keys(before), ...Object.keys(now)])]
    .filter((name) => before[name] !== now[name])
    .toSorted((one, other) => Number(one !== MAIN) - Number(other !== MAIN) || one.localeCompare(other));
  let [changes, added, removed] = ["", 0, 0];
  for (const name of names) {
    const [from, to] = [name in before ? `a/${name}` : "/dev/null", name in now ? `b/${name}` : "/dev/null"];
    changes += `diff --git a/${name} b/${name}\n`;
    if (`${before[name]}${now[name]}`.includes("\0")) {
      changes += `Binary files ${from} and ${to} differ\n`;
      continue;
    }
    changes += `--- ${from}\n+++ ${to}\n`;
    const rows = pairs(linesOf(before[name]), linesOf(now[name]));
    added += rows.filter(({ sign }) => sign === "+").length;
    removed += rows.filter(({ sign }) => sign === "-").length;
    const near = rows.map((_, place) => rows.slice(Math.max(0, place - 3), place + 4).some(({ sign }) => sign !== " "));
    rows.forEach(({ sign, line }, place) => {
      if (!near[place]) return;
      if (!near[place - 1]) changes += "@@ -1 +1 @@\n";
      changes += `${sign}${line}\n`;
    });
  }
  return { changes, added, removed };
}

const said = (text: string, key: string) => new RegExp(`^${key}: (.*)$`, "m").exec(/^---\n(.*?)\n---/s.exec(text)?.[1] ?? "")?.[1];

/** The skills of the person and of the projects, with every version, as crates/core/src/library.rs keeps them. */
export class Books {
  readonly books: Book[] = [];
  /** Two programs read one folder, so that a skill cannot be given to one of them alone. */
  isShared = false;
  private readonly core: MockCore;
  private count = 0;

  constructor(core: MockCore) {
    this.core = core;
  }

  // What happens on the Mac

  /** Lies there from the beginning. */
  add(book: Omit<Book, "versions">, at: string) {
    const kept: Book = { ...book, versions: [] };
    this.books.push(kept);
    for (const [place, spot] of kept.spots.entries()) {
      if (place === 0 || !same(spot.files, kept.spots[0]!.files)) this.keep(kept, spot, { at, by: "first" });
    }
    return kept;
  }

  /** An agent or an editor writes files. Without a place it is in all of them. */
  write(id: string, files: Files, more: Partial<KeptVersion> = {}) {
    this.writeUnseen(id, files, more);
    this.core.push({ type: "library" });
  }

  /** The same before the core has looked at the folders again. */
  writeUnseen(id: string, files: Files, more: Partial<KeptVersion> = {}) {
    const book = this.the(id);
    const spots = book.spots.filter(({ path }) => !more.place || path === more.place);
    for (const spot of spots) spot.files = { ...spot.files, ...files };
    this.keep(book, spots[0]!, { by: "outside", ...more });
  }

  /** The words of a skill as they lie there now. */
  textOf(id: string, place = 0): string {
    return this.the(id).spots[place]!.files[MAIN]!;
  }

  private the(id: string): Book {
    const book = this.books.find((one) => one.id === id);
    if (!book) throw new Refusal(word("Такого скилла больше нет", "This skill is gone"));
    return book;
  }

  private place(book: Book, spot: Spot | undefined): string | undefined {
    return spot && spot !== book.spots[0] && !same(spot.files, book.spots[0]!.files) ? spot.path : undefined;
  }

  private keep(book: Book, spot: Spot, more: Partial<KeptVersion> & Pick<KeptVersion, "by">) {
    const place = this.place(book, spot);
    const own = book.versions.findLast((version) => version.place === place);
    if (own && same(own.files, spot.files)) return;
    const before = own ?? book.versions.findLast((version) => version.place === undefined);
    const { added, removed } = printed(before?.files ?? {}, spot.files);
    this.count += 1;
    const version = { at: new Date().toISOString(), added, removed, ...more, id: String(this.count), place };
    book.versions.push({ ...version, files: { ...spot.files } });
  }

  private seen(book: Book): Kept {
    const files = book.spots[0]?.files ?? book.versions.at(-1)!.files;
    const places = book.spots.map((spot) => ({ path: spot.path, programs: spot.programs, same: same(spot.files, files) }));
    return {
      id: book.id,
      name: said(files[MAIN]!, "name") ?? book.folder.replace(/\.md$/, ""),
      description: (said(files[MAIN]!, "description") ?? "").replaceAll(/^["']|["']$/g, ""),
      projectId: book.projectId,
      places,
      apart: places.some((one) => !one.same),
      changedAt: book.versions.map(({ at }) => at).toSorted().at(-1)!,
      versions: book.versions.length,
      files: Object.keys(files).length,
      command: book.command || undefined,
      gone: book.gone ? true : undefined,
    };
  }

  private page(book: Book, path: string, place?: string): SkillPage {
    const spot = book.spots.find((one) => one.path === place) ?? book.spots[0];
    const text = (spot?.files ?? book.versions.at(-1)!.files)[path];
    if (text === undefined) throw new Refusal(word("Такого файла у скилла уже нет", "The skill no longer has this file"));
    if (text.includes("\0")) return {};
    return text.length > 256 * 1024 ? { text: text.slice(0, 256 * 1024), cut: true } : { text };
  }

  private opened(book: Book, place?: string): OpenedSkill {
    const spot = place === undefined ? book.spots[0] : book.spots.find(({ path }) => path === place);
    if (place !== undefined && !spot) throw new Refusal(word("Такого места у этого скилла нет", "This skill has no such place"));
    const files = spot?.files ?? book.versions.at(-1)!.files;
    const newest = spot ? book.versions.findLast((version) => version.place === this.place(book, spot)) : book.versions.at(-1);
    return {
      skill: this.seen(book),
      text: files[MAIN]!,
      files: Object.entries(files).map(([path, text]) => ({ path, size: Buffer.byteLength(text), sum: sumOf(text) })),
      version: newest!.id,
      versions: book.versions.toReversed().map(({ files: _files, ...version }) => version),
    };
  }

  // Requests

  /** Undefined when the request is about something else. */
  answer(request: string, id: string, url: URL, body: any): unknown {
    const place = url.searchParams.get("place") ?? undefined;
    const answer = (book: Book, spot?: string) => {
      this.core.push({ type: "library" });
      return this.opened(book, spot);
    };
    switch (request) {
      case "GET library": {
        const skills = this.books.map((book) => this.seen(book)).toSorted((a, b) => a.name.localeCompare(b.name));
        const since = this.books.flatMap(({ versions }) => versions.map(({ at }) => at)).toSorted()[0];
        return { skills, keptSince: since } satisfies Library;
      }
      case "GET library/:id":
        return this.opened(this.the(id), place);
      case "GET library/:id/file":
        return this.page(this.the(id), url.searchParams.get("path")!, place);
      case "GET library/:id/versions":
        return this.old(this.the(id), url.pathname.split("/")[5]!);
      case "POST library":
        return answer(this.make(body));
      case "PUT library/:id":
        return this.save(this.the(id), body, answer);
      case "POST library/:id/restore":
        return this.restore(this.the(id), body.version, answer);
      case "POST library/:id/join": {
        const book = this.the(id);
        const { files } = book.spots.find(({ path }) => path === body.place)!;
        for (const spot of book.spots) spot.files = { ...files };
        this.keep(book, book.spots[0]!, { by: "you" });
        return answer(book);
      }
      case "PUT library/:id/programs":
        return answer(this.give(this.the(id), body.programs));
      case "DELETE library/:id": {
        const book = this.the(id);
        if (Object.values(book.spots[0]!.files).some((text) => text.length > 2_000_000)) {
          const file = `${book.spots[0]!.path}/film.mov`;
          throw new Refusal(
            word(
              `В истории нет файла ${file}: он большой. Такую папку убери сам`,
              `The history does not have ${file}: it is large. Remove such a folder yourself`,
            ),
          );
        }
        book.gone = book.spots;
        book.spots = [];
        this.core.push({ type: "library" });
        return {};
      }
      default:
        return undefined;
    }
  }

  private old(book: Book, id: string): OldVersion {
    const version = book.versions.find((one) => one.id === id);
    if (!version) throw new Refusal(word("Такой версии нет", "There is no such version"));
    const earlier = book.versions.slice(0, book.versions.indexOf(version));
    const before =
      earlier.findLast(({ place }) => place === version.place) ?? earlier.findLast(({ place }) => place === undefined);
    const { files, ...about } = version;
    return { version: about, text: files[MAIN]!, changes: printed(before?.files ?? {}, files).changes };
  }

  private save(book: Book, { text, was, note, place }: any, answer: (book: Book, place?: string) => OpenedSkill) {
    if (!text.trim()) throw new Refusal(word("Пустой скилл ни к чему. Его можно удалить", "An empty skill is of no use. You can delete it"));
    if (this.opened(book, place).version !== was) {
      throw new Refusal(word("Скилл изменился, пока ты его правил", "The skill changed while you were editing it"), 409, "changed");
    }
    const { files } = book.spots.find(({ path }) => path === place) ?? book.spots[0]!;
    const together = book.spots.filter((spot) => same(spot.files, files));
    for (const spot of together) spot.files = { ...spot.files, [MAIN]: text };
    this.keep(book, together[0]!, { by: "you", note });
    return answer(book, place);
  }

  private restore(book: Book, id: string, answer: (book: Book) => OpenedSkill) {
    const version = book.versions.find((one) => one.id === id);
    if (!version) throw new Refusal(word("Такой версии нет", "There is no such version"));
    const main = book.spots[0]?.files;
    book.spots = book.gone ?? book.spots;
    book.gone = undefined;
    for (const spot of book.spots) if (!main || same(spot.files, main)) spot.files = { ...version.files };
    this.keep(book, book.spots[0]!, { by: "restore", note: version.at });
    return answer(book);
  }

  private make({ name, description, text, programs }: any): Book {
    if (!/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(name)) throw new Refusal(word("В имени только буквы, цифры, дефис и точка, без пробелов", "A name has only letters, digits, hyphens and dots, no spaces"));
    if (this.books.some((book) => book.folder === name && !book.gone)) throw new Refusal(word("Скилл с таким именем уже есть", "There is already a skill with this name"));
    if (programs.length === 0) throw new Refusal(word("Выбери, какая программа будет знать этот скилл", "Choose which program should know this skill"));
    const files = { [MAIN]: text ?? `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n` };
    const book: Book = { id: `yours:${name.toLowerCase()}`, folder: name, spots: [], versions: [] };
    this.lay(book, programs, files);
    this.books.push(book);
    this.keep(book, book.spots[0]!, { by: "you" });
    return book;
  }

  /** On the shelves that these programs read, and no others do. */
  private lay(book: Book, programs: Provider[], files: Files) {
    const fit = shelves.filter(([, readers]) => readers.every((reader) => programs.includes(reader)));
    const covered = new Set<Provider>();
    book.spots = fit.flatMap(([folder, readers]) => {
      if (readers.every((reader) => covered.has(reader))) return [];
      for (const reader of readers) covered.add(reader);
      return [{ path: `${HOME}${folder}/${book.folder}`, programs: readers, files: { ...files } }];
    });
  }

  private give(book: Book, programs: Provider[]): Book {
    if (programs.length === 0) throw new Refusal(word("Скилл, которого никто не знает, лучше удалить", "A skill that nobody knows is better deleted"));
    if (this.isShared && programs.length < 3) {
      throw new Refusal(word("Папку, которую читает Claude Code, у тебя читает и другая программа, выдать скилл только одной нельзя", "The folder that Claude Code reads is also read by another program here, so the skill cannot be given to one of them alone"));
    }
    this.lay(book, programs, book.spots[0]!.files);
    return book;
  }
}
