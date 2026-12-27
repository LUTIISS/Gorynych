// Reads the documents and says what in them is not so any more: a link that leads nowhere, a file, a function, a setting, a command, a
// request or a commit that is not there. By hand: node scripts/docs.ts. With the units of the page it runs as web/src/docs.test.ts, so
// a change that takes a name away is red until the documents know it.
//
// It only knows names, not whether a sentence is true. What stands in `backticks` is a name, and a made-up one is written in capitals: NAME.
// What stands in “…” or «…» is read by a person somewhere in the app, letter by letter.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, normalize } from "node:path";

const ROOT = join(import.meta.dirname, "..");

/** Agents and people read these in ten minutes. The contract is looked things up in, and not read. */
const MOST_LINES = 250;
const LONG = ["docs/api.md", "README.md", "THIRD-PARTY.md"];
/** Antigravity cuts a longer file off, and Claude Code follows a shorter one better. */
const MOST_OF_RULES = { lines: 200, bytes: 24_000 };

/** Files with names of ours in them. */
const CODE = /\.(rs|ts|tsx|go|mjs|js|cpp|patch|css|html|sh|toml|yml|json|plist|strings|sql|webmanifest)$/;
/** One of these is there, or the document is wrong. Another file may be one that the app writes, and then the code speaks of it. */
const SOURCE = /\.(rs|ts|tsx|go|mjs|js|cpp|css|sh)$/;
const FILE = /^[\w@.~*-]+(\/[\w@.~*-]+)*\.(rs|tsx?|go|mjs|js|cpp|patch|css|html|sh|toml|ya?ml|json|jsonl|plist|strings|sql|md|txt|svg|webmanifest)$/;
/** What pnpm knows without a script. */
const OF_PNPM = new Set(["install", "exec", "add", "dlx"]);

export interface Repository {
  /** Every path that git knows or will know, with what is in those that have names of ours. */
  files: string[];
  read(path: string): string;
  /** The first lines of the commits. Missing where there is no history, as in the copies that GitHub tests. */
  commits?: string[];
}

export interface Trouble {
  where: string;
  what: string;
}

export function repository(root = ROOT): Repository {
  const git = (...words: string[]) => execFileSync("git", words, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean);
  const isWhole = git("rev-parse", "--is-shallow-repository")[0] === "false";
  return {
    // Also those that nobody has committed yet, and without those that are gone already.
    files: git("-c", "core.quotepath=off", "ls-files", "--cached", "--others", "--exclude-standard").filter((path) => existsSync(join(root, path))),
    read: (path) => readFileSync(join(root, path), "utf8"),
    commits: isWhole ? git("log", "--format=%s") : undefined,
  };
}

/** All that is wrong in all documents. */
export function look(repo: Repository): Trouble[] {
  const known = new Known(repo);
  const documents = repo.files.filter((path) => path.endsWith(".md"));
  const inEach = documents.flatMap((path) => new Document(path, repo.read(path), known).look());
  return [...inEach, ...rules(repo), ...map(repo, documents), ...names(repo), ...contract(repo)];
}

/** What the code has. */
class Known {
  readonly files: Set<string>;
  readonly folders = new Set<string>();
  readonly names = new Map<string, string[]>();
  readonly commits?: string[];
  readonly #repo: Repository;
  readonly #code: string[];
  #words?: Set<string>;
  readonly #texts = new Map<string, string>();

  constructor(repo: Repository) {
    this.#repo = repo;
    this.commits = repo.commits;
    this.files = new Set(repo.files);
    this.#code = repo.files.filter((path) => CODE.test(path) && !/-lock\.yaml$|(^|\/)scripts\/docs\.ts$|docs\.test\.ts$/.test(path));
    for (const path of repo.files) {
      this.names.set(basename(path), [...(this.names.get(basename(path)) ?? []), path]);
      for (let up = dirname(path); up !== "."; up = dirname(up)) this.folders.add(up);
    }
  }

  text(path: string): string {
    if (!this.#texts.has(path)) this.#texts.set(path, this.#repo.read(path));
    return this.#texts.get(path)!;
  }

  has(word: string): boolean {
    this.#words ??= new Set(this.#code.flatMap((path) => this.text(path).match(/[A-Za-z_$][\w$]*/g) ?? []));
    return this.#words.has(word);
  }

  /** The code speaks of it, like of a file that the app writes. */
  speaksOf(words: string): boolean {
    return this.#code.some((path) => this.text(path).includes(words));
  }

  /** A person reads it somewhere. */
  shows(words: string): boolean {
    return this.#code.some((path) => !/(^|\/)tests\/|\.test\.ts$/.test(path) && this.text(path).includes(words));
  }

  /** A whole path, or the end of one: `risk/acts.rs`. */
  ending(path: string): string[] {
    return (this.names.get(basename(path)) ?? []).filter((one) => one === path || one.endsWith(`/${path}`));
  }

  /** `Core::finish`, `Order::Wake`, `log::waited`, `gorynych_stand_in::install`. */
  hasIn(owner: string, name: string): boolean {
    const isOwner = new RegExp(`\\b(struct|enum|trait|type|class|interface)\\s+${owner}\\b|\\bimpl\\b[^{\\n]*\\b${owner}\\b`);
    const isNamed = new RegExp(`\\b(fn|const|static|struct|enum|type)\\s+${name}\\b|^\\s*(pub\\s+)?${name}\\s*[,({=:]`, "m");
    const crate = this.crates().get(owner.replaceAll("_", "-"));
    const isHis = (path: string) => (crate ? path.startsWith(`${crate}/src/`) : basename(path) === `${owner}.rs` || isOwner.test(this.text(path)));
    return this.#code.some((path) => isHis(path) && isNamed.test(this.text(path)));
  }

  /** The scripts of a folder of packages, or of all of them. */
  scripts(folder?: string): Set<string> {
    const all = [...this.files].filter((path) => basename(path) === "package.json" && (!folder || dirname(path) === folder));
    return new Set(all.flatMap((path) => Object.keys((JSON.parse(this.text(path)) as { scripts?: object }).scripts ?? {})));
  }

  crates(): Map<string, string> {
    const all = [...this.files].filter((path) => basename(path) === "Cargo.toml" && dirname(path) !== ".");
    return new Map(all.map((path) => [/^name = "(.+)"/m.exec(this.text(path))?.[1] ?? "", dirname(path)]));
  }
}

/** The parts of a document that are read in different ways. */
interface Piece {
  line: number;
  text: string;
  kind: "words" | "sh" | "diagram" | "code";
}

function* pieces(text: string): Generator<Piece> {
  let kind: Piece["kind"] = "words";
  for (const [place, line] of text.split("\n").entries()) {
    const fence = /^\s*```(\w*)/.exec(line);
    if (!fence) yield { line: place + 1, text: line, kind };
    else if (kind !== "words") kind = "words";
    else kind = fence[1] === "sh" ? "sh" : fence[1] === "mermaid" ? "diagram" : "code";
  }
}

class Document {
  readonly #path: string;
  readonly #text: string;
  readonly #known: Known;
  readonly #troubles: Trouble[] = [];
  #line = 0;

  constructor(path: string, text: string, known: Known) {
    this.#path = path;
    this.#text = text;
    this.#known = known;
  }

  look(): Trouble[] {
    const lines = this.#text.trimEnd().split("\n").length;
    if (lines > MOST_LINES && !LONG.includes(this.#path)) this.#say(`has ${lines} lines, and ${MOST_LINES} are the most`);
    let folder = "";
    for (const { line, text, kind } of pieces(this.#text)) {
      this.#line = line;
      const whose = /\/Users\/(?!you\b|me\b|Shared\b|\.\.\.)[^\s/`]+|[\w.+-]+@(?!v?\d)[\w-]+\.[a-z]{2,}/i.exec(text);
      if (whose) this.#say(`${whose[0]} belongs to somebody`);
      if (kind === "words") this.#words(text);
      if (kind === "diagram") for (const [path] of text.matchAll(/[\w.-]+(\/[\w.-]+)+/g)) if (this.#isOurs(path)) this.#file(path);
      if (kind === "sh") folder = this.#shell(text, folder);
      else folder = "";
    }
    if (this.#path !== "THIRD-PARTY.md") this.#quotes();
    return this.#troubles;
  }

  /** The words of a button, a title, a notice. They may go on in the next line. */
  #quotes() {
    const words = this.#text.replaceAll(/```[\s\S]*?```|`[^`\n]*`/g, (code) => code.replaceAll(/[^\n]/g, " "));
    for (const { 0: quoted, index } of words.matchAll(/“[^”]+”|«[^»]+»/g)) {
      this.#line = words.slice(0, index).split("\n").length;
      const said = quoted.slice(1, -1).replaceAll(/\s+/g, " ").replace(/[.,]$/, "");
      if (!this.#known.shows(said)) this.#say(`nobody reads ${quoted.replaceAll(/\s+/g, " ")} anywhere`);
    }
  }

  #say(what: string) {
    this.#troubles.push({ where: `${this.#path}:${this.#line}`, what });
  }

  #words(text: string) {
    for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) this.#link(target!);
    // What others are called is their business.
    if (this.#path === "THIRD-PARTY.md") return;
    for (const [, name, file] of text.matchAll(/`([A-Za-z_]\w*)` in `([\w./-]+\.\w+)`/g)) {
      const found = this.#known.ending(file!);
      const isIn = (path: string) => new RegExp(`\\b${name}\\b`).test(this.#known.text(path));
      if (found.length > 0 && !found.some(isIn)) this.#say(`there is no ${name} in ${file}`);
    }
    for (const [, span] of text.matchAll(/(?<!`)`([^`]+)`(?!`)/g)) this.#span(span!);
  }

  #link(target: string) {
    if (/^(https?|mailto):/.test(target)) return;
    const [path = "", anchor] = target.split("#");
    const there = path === "" ? this.#path : normalize(join(path.startsWith("/") ? "" : dirname(this.#path), path));
    const whole = there.replace(/\/$/, "");
    if (!this.#known.files.has(whole) && !this.#known.folders.has(whole)) return this.#say(`the link to ${target} leads nowhere`);
    if (anchor && there.endsWith(".md") && !anchors(this.#known.text(there)).has(anchor)) this.#say(`there is no heading #${anchor} in ${there}`);
  }

  /** The first part of it is a folder of ours. */
  #isOurs(path: string): boolean {
    return path.includes("/") && this.#known.folders.has(path.split("/")[0]!);
  }

  #file(said: string): boolean {
    // `version-N.sql`, `themes/NAME`: a made-up name stands for any.
    const path = said.replace(/^\.\//, "").replace(/:\d+(-\d+)?$/, "").replace(/\/$/, "").replaceAll(/\b(N|NAME)\b/g, "*");
    const known = this.#known;
    // Only an ending, `.spec.ts`.
    if (/^(\.\w+)+$/.test(path) && [...known.files].some((one) => one.endsWith(path))) return true;
    if (path.includes("*")) {
      const like = new RegExp(`(^|/)${path.replaceAll(".", "\\.").replaceAll("*", "[^/]*")}$`);
      if (![...known.files, ...known.folders].some((one) => like.test(one))) this.#say(`nothing is called ${said}`);
      return true;
    }
    if (known.files.has(path) || known.folders.has(path) || known.ending(path).length > 0) return true;
    if (!SOURCE.test(path) && known.speaksOf(basename(path))) return true;
    this.#say(`there is no ${said}`);
    return false;
  }

  /** Something in backticks. */
  #span(said: string) {
    const span = said.trim();
    if (FILE.test(span.replace(/:\d+(-\d+)?$/, "")) || (this.#isOurs(span) && /^[\w./*-]+$/.test(span))) return void this.#file(span);
    if (/^(cargo|pnpm|node|go|git show|git log) /.test(span) || /^(packaging|scripts)\/\S+\.sh/.test(span)) return void this.#shell(span, "");
    const test = /^--test (\w+)$/.exec(span);
    if (test) return this.#test(test[1]!);
    const request = /^(GET|POST|PUT|PATCH|DELETE) (\/api\/\S*)/.exec(span);
    if (request) return;
    for (const [, owner, name] of span.matchAll(/\b([A-Za-z_]\w*)::(\w+)(?!::)/g)) {
      if (!this.#known.hasIn(owner!, name!)) this.#say(`there is no ${owner}::${name}`);
    }
    // `KEEP_ME`, `keep_me`, `keepMe` and `KeepMe` are names of the code. A single word in small letters may be anything.
    for (const [name] of span.replaceAll(/\w+::\w+/g, " ").matchAll(/(?<![\w./@#%-])[A-Za-z_$]\w*(?![\w./@-]*\/)/g)) {
      const isName = /[a-z]_[a-z]|[A-Z]_[A-Z]|[a-z]{2}[A-Z]|[A-Z][a-z]+[A-Z]/.test(name);
      if (isName && !this.#known.has(name)) this.#say(`nothing is called ${name}`);
    }
  }

  #test(name: string, folder?: string) {
    const there = [...this.#known.files].some((path) => path.endsWith(`/tests/${name}.rs`) && (!folder || path.startsWith(`${folder}/`)));
    if (!there) this.#say(`there is no file of tests called ${name}`);
  }

  /** A line for a terminal. Tells in which folder the next one runs. */
  #shell(line: string, folder: string): string {
    const known = this.#known;
    let here = folder;
    const [words = ""] = line.split(/\s+#\s/);
    for (const part of words.split(/&&|\|\||[;|]/)) {
      const all = part.trim().split(/\s+/).filter((word) => !/^[A-Z_]+=/.test(word));
      const [program = "", ...rest] = all;
      for (const [name] of part.matchAll(/\bGORYNYCH_[A-Z_]+/g)) if (!known.has(name)) this.#say(`nothing is called ${name}`);
      const after = (flag: string) => rest[rest.indexOf(flag) + 1];
      // From where one stands, or from the root.
      const isThere = (path: string) => [here, "", "web", "site"].some((from) => known.files.has(normalize(join(from, path))));
      if (program === "cd" && rest[0] && !/^[~$/]/.test(rest[0])) {
        here = normalize(join(rest[0] === ".." ? here : "", rest[0]));
        if (here !== "." && !known.folders.has(here)) this.#say(`there is no folder ${here}`);
      }
      if (program === "cargo" && rest.includes("-p")) {
        const crate = known.crates().get(after("-p")!);
        if (!crate) this.#say(`there is no crate ${after("-p")}`);
        if (crate && rest.includes("--test")) this.#test(after("--test")!, crate);
        const module = /^(\w+)::/.exec(rest.at(-1) ?? "")?.[1];
        if (crate && module && known.ending(`${module}.rs`).length === 0) this.#say(`there is no module ${module}`);
      }
      if (program === "pnpm" && rest[0] && !OF_PNPM.has(rest[0])) {
        const scripts = known.scripts(known.files.has(`${here}/package.json`) ? here : undefined);
        if (!scripts.has(rest[0])) this.#say(`pnpm has no script ${rest[0]}`);
      }
      if (program === "node" || program === "pnpm" || /^(packaging|scripts)\//.test(program)) {
        for (const word of [program, ...rest]) if (FILE.test(word) && !isThere(word)) this.#say(`there is no ${word}`);
      }
      const project = /--project=([\w-]+)/.exec(part)?.[1];
      if (project && !known.speaksOf(`name: "${project}"`)) this.#say(`there is no project ${project}`);
    }
    const commit = /git show ['"]?:\/([^'"`]+)/.exec(line)?.[1]?.trim();
    if (commit && known.commits?.every((first) => !first.includes(commit))) this.#say(`no commit is called "${commit}"`);
    return here;
  }
}

/** As GitHub makes them of the headings. */
function anchors(text: string): Set<string> {
  const seen = new Map<string, number>();
  const found = new Set<string>();
  for (const { text: line, kind } of pieces(text)) {
    const heading = kind === "words" ? /^#{1,6}\s+(.+?)\s*$/.exec(line)?.[1] : undefined;
    if (heading === undefined) continue;
    const name = heading.toLowerCase().replaceAll(/[^\p{L}\p{N}\s_-]/gu, "").replaceAll(/\s/g, "-");
    const times = seen.get(name) ?? 0;
    seen.set(name, times + 1);
    found.add(times === 0 ? name : `${name}-${times}`);
  }
  return found;
}

/** One text for all agents, and short enough for each of them. */
function rules(repo: Repository): Trouble[] {
  const troubles: Trouble[] = [];
  const text = repo.read("AGENTS.md");
  if (text.split("\n").length > MOST_OF_RULES.lines || Buffer.byteLength(text) > MOST_OF_RULES.bytes) {
    troubles.push({ where: "AGENTS.md", what: `is longer than ${MOST_OF_RULES.lines} lines or ${MOST_OF_RULES.bytes} bytes` });
  }
  const [first, ...more] = repo.read("CLAUDE.md").replaceAll(/<!--[\s\S]*?-->/g, "").trim().split("\n");
  if (first !== "@AGENTS.md" || more.length > 0) {
    troubles.push({ where: "CLAUDE.md", what: "has only to say @AGENTS.md: the rules stand there, once for all" });
  }
  return troubles;
}

/** Whoever begins at the map finds every document. */
function map(repo: Repository, documents: string[]): Trouble[] {
  const linked = new Set(["docs/README.md"]);
  for (const path of linked) {
    for (const [, target] of repo.read(path).matchAll(/\]\(([^)#\s]+)/g)) {
      const there = normalize(join(dirname(path), target!));
      if (there.startsWith("docs/") && documents.includes(there)) linked.add(there);
    }
  }
  const lost = documents.filter((path) => path.startsWith("docs/") && !linked.has(path));
  return lost.map((where) => ({ where, what: "is not on the map, docs/README.md" }));
}

/** What docs/api.md has to know by name: every push, and every code of a refusal. */
function names(repo: Repository): Trouble[] {
  const text = repo.read("docs/api.md");
  const from = (path: RegExp, name: RegExp) =>
    repo.files.filter((one) => path.test(one)).flatMap((one) => [...repo.read(one).matchAll(name)].map(([, found]) => found!));
  const pushes = from(/^web\/src\/api\/types\.ts$/, /^ {2}\| \{ type: "(\w+)"/gm);
  const codes = from(/^apps\/server\/src\/\w+\.rs$/, /\brefuse\(\s*StatusCode::\w+,\s*"(\w+)"/g);
  const isNamed = (name: string) => new RegExp(`["\`]${name}["\`]`).test(text);
  const troubles = (what: string, all: string[]) =>
    [...new Set(all)].filter((one) => !isNamed(one)).map((one) => ({ where: "docs/api.md", what: `says nothing of the ${what} ${one}` }));
  return [...troubles("push", pushes), ...troubles("code", codes)];
}

/** The requests of the service, and those that docs/api.md speaks of. */
function contract(repo: Repository): Trouble[] {
  const inCode = new Set<string>();
  // What plain.rs and believe.rs have are pages, beside the API.
  for (const path of repo.files.filter((path) => /^apps\/server\/src\/(?!plain\.|believe\.)\w+\.rs$/.test(path))) {
    const code = repo.read(path);
    // Files of a chat and of a project have the same requests, so their address is put together (papers.rs).
    const places = [...code.matchAll(/"(\/[\w{}/]+\/papers)"/g)].map(([, place]) => place!);
    for (const [, made, way, methods] of code.matchAll(/\.route\((&format!\()?"([^"]+)"\)?,\s*(.+)$/gm)) {
      const ways = made ? places.map((place) => way!.replace("{place}", place)) : [way!];
      for (const [, method] of methods!.matchAll(/\b(get|post|put|patch|delete)\(/g)) {
        for (const whole of ways) inCode.add(`${method!.toUpperCase()} ${plain(`/api${whole}`)}`);
      }
    }
  }
  const text = repo.read("docs/api.md").replaceAll(/`([A-Z]+)\n\s*(\/api)/g, "`$1 $2");
  const requests = [...text.matchAll(/\b(GET|POST|PUT|PATCH|DELETE) (\/api\/[\w:./]+)/g)];
  const said = new Set(requests.map(([, method, way]) => `${method} ${plain(way!.replace(/[.]$/, ""))}`));
  // `/api/projects/:id/papers/...`: all of them, told of together.
  const together = [...text.matchAll(/(\/api\/[\w:/]+\/)\.\.\./g)].map(([, way]) => plain(way!));
  const isSaid = (one: string) => said.has(one) || together.some((way) => one.split(" ")[1]!.startsWith(way));
  return [
    ...[...inCode].filter((one) => !isSaid(one)).map((one) => ({ where: "docs/api.md", what: `says nothing of ${one}` })),
    ...[...said]
      .filter((one) => !inCode.has(one))
      .map((one) => ({ where: "docs/api.md", what: `speaks of ${one}, and the service has no such request` })),
  ];
}

/** Whatever an id is called. */
const plain = (way: string) => way.replaceAll(/\{\w+\}|:\w+/g, ":id");

if (import.meta.main) {
  const troubles = look(repository());
  for (const { where, what } of troubles) console.log(`${where}  ${what}`);
  console.log(troubles.length === 0 ? "The documents name nothing that is not there." : `\n${troubles.length} to correct.`);
  process.exitCode = troubles.length === 0 ? 0 : 1;
}
