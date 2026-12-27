// Whatever the service and the page tell each other is written down twice: in Rust, and in web/src/api/types.ts. Here both are read and laid
// side by side, field by field: one that has another name, is another thing, or may be missing on one side only. Nothing else sees it, since
// the tests of the page speak to a pretended Mac that has read the same types.ts. By hand: node scripts/contract.ts. With the units of the
// page it runs as web/src/contract.test.ts.
//
// Of Rust it reads what serde writes and takes, with the rules that are in use here. One that it does not know is an error and not a guess.
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

const ROOT = join(import.meta.dirname, "..");

/** Where a shape has another name in Rust, or where there are several of its name: the end of the path, and the name. Two are one to the page. */
const ELSEWHERE: Record<string, string> = {
  ActionName: "model.rs LiveTool",
  AppSetup: "lib.rs Facts",
  Branch: "model.rs Branch",
  BringWish: "bring.rs Wish",
  Brought: "trust.rs Brought",
  Change: "changes.rs Change",
  Changes: "changes.rs Changes",
  Deed: "chronicle.rs Done",
  Entrance: "entrance.rs Stands",
  EventBody: "model.rs Body",
  FilesReturned: "before.rs TakenBack",
  FilesWish: "before.rs Wish",
  Found: "model.rs Found",
  HadMind: "mind.rs Had",
  InsideCopy: "copies.rs Inside",
  Item: "digest.rs Item",
  Kept: "library.rs Kept",
  Knock: "knocks.rs Asked",
  Left: "model.rs Left",
  Live: "model.rs Live",
  Mending: "server/src/changes.rs Lines",
  Near: "near.rs NearNow",
  NewKey: "guard.rs Key",
  Note: "notes.rs NoteRow",
  Offer: "bring.rs Offer",
  OpenedSkill: "library.rs Opened",
  OtherMac: "there.rs Shown",
  Paper: "core/src/papers.rs Paper",
  PaperInside: "inside.rs Inside",
  PaperOfChat: "made.rs Made",
  PaperTable: "tables.rs Table",
  PaperText: "papers.rs Words",
  Part: "health.rs Part",
  ProfileInside: "profile.rs Inside",
  Push: "model.rs Push + lib.rs News + there.rs Heard",
  PushFromThere: "mac.rs Told",
  Reason: "sorting.rs Reason",
  SkillPage: "library.rs Page",
  State: "model.rs State",
  Version: "model.rs Version",
  View: "model.rs View",
};

/** Shapes that no type in Rust stands beside, and why. */
const ONLY_HERE: Record<string, string> = {
  AppFacts: "written by hand in api.rs",
  Cell: "a sheet with looks is read by the page",
  Choice: "the core keeps it and does not look inside",
  FaceQuestion: "written by hand in guard.rs",
  Hello: "written by hand in guard.rs",
  KeyQuestion: "written by hand in guard.rs",
  LetIn: "written by hand in entrance.rs",
  Needs: "a word of guard.rs",
  Pauses: "written by hand in api.rs",
  Refusal: "written by hand in api.rs",
  Settings: "the core keeps them and does not look inside",
  WhyNot: "a word of entrance.rs",
};

/** Differences that are meant, by the shape and the field, and why. */
const MEANT: Record<string, string> = {
  "Brief.tried": "of no use to the page",
  "Digest.seq": "of no use to the page",
  "Miss.device": "of no use to the page",
  "Miss.name": "the Mac adds the name of the device",
  "Move.path": "what has moved is told as a wish, so that it can be sent back",
  "Move.projectId": "what has moved is told as a wish, so that it can be sent back",
  "OtherMac.chats": "they come with the push alone",
  "OtherMac.live": "they come with the push alone",
  "Project.mac": "put there by the page",
  "PushFromThere(unknown)": "stays between the two Macs",
  "PushFromThere(whole)": "stays between the two Macs",
  "Tasks.lacks": "whoever may not move a card is refused, and only that lacks `moves`",
  "GithubDays.lacks": "as with the tasks",
};

/** `string`, `number`, `boolean`, `null`, or a word with its quotes. `any` is what nobody looks into. `from`: the file in which Rust speaks of it. */
type Shape = string | { name: string; from?: string } | { list: Shape } | { row: Shape[] } | { map: Shape } | { fields: Fields } | { one: Shape[] };
type Fields = Map<string, { of: Shape; maybe: boolean }>;

const either = (all: Shape[]): Shape => {
  const flat = all.flatMap((one) => (typeof one === "object" && "one" in one ? one.one : [one]));
  return flat.length === 1 ? flat[0]! : { one: flat };
};
const choices = (shape: Shape): Shape[] => (typeof shape === "object" && "one" in shape ? shape.one : [shape]);
const without = (shape: Shape, what: string) => either(choices(shape).filter((one) => one !== what));

function fieldsOf(shape: Shape): Fields {
  if (typeof shape === "object" && "fields" in shape) return shape.fields;
  throw new Error(`${said(shape)} has no fields`);
}

const said = (shape: Shape): string => {
  if (typeof shape === "string") return shape;
  if ("name" in shape) return shape.name;
  if ("list" in shape) return `${said(shape.list)}[]`;
  if ("row" in shape) return `[${shape.row.map(said).join(", ")}]`;
  if ("map" in shape) return `by name ${said(shape.map)}`;
  return "one" in shape ? shape.one.map(said).join(" | ") : `{ ${[...shape.fields.keys()].join(", ")} }`;
};

/** The types of TypeScript, as far as types.ts has them. */
export class Page {
  readonly types = new Map<string, string>();
  private tokens: string[] = [];
  private at = 0;

  constructor(source: string) {
    const plain = source
      .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|\breadonly /g, "")
      .replace(/^export interface (\w+) extends ([^{]+) \{/gm, "export type $1 = $2 & {")
      .replace(/^export interface (\w+) \{/gm, "export type $1 = {");
    for (const [, name, type] of plain.matchAll(/^export type (\w+) =([\s\S]*?)(?=^(?:export|const|import) |(?![\s\S]))/gm)) this.types.set(name!, type!);
  }

  /** What stands behind a name. */
  whole = (shape: Shape): Shape => {
    if (typeof shape !== "object" || !("name" in shape)) return shape;
    const text = this.types.get(shape.name);
    if (text === undefined) throw new Error(`the page has no ${shape.name}`);
    const [tokens, at] = [this.tokens, this.at];
    [this.tokens, this.at] = [text.match(/"[^"]*"|\w+|[^\s\w"]/g) ?? [], 0];
    const read = this.union();
    [this.tokens, this.at] = [tokens, at];
    return this.whole(read);
  };

  private takes(token: string): boolean {
    if (this.tokens[this.at] !== token) return false;
    this.at++;
    return true;
  }

  private wants(token: string) {
    if (!this.takes(token)) throw new Error(`${token} was expected before ${this.tokens.slice(this.at, this.at + 8).join(" ")}`);
  }

  private union(): Shape {
    this.takes("|");
    const all = [this.both()];
    while (this.takes("|")) all.push(this.both());
    return either(all);
  }

  private both(): Shape {
    const all = [this.one()];
    while (this.takes("&")) all.push(this.one());
    return all.length === 1 ? all[0]! : { fields: new Map(all.flatMap((shape) => [...fieldsOf(this.whole(shape))])) };
  }

  private one(): Shape {
    let shape = this.alone();
    while (this.takes("[")) {
      if (this.takes("]")) shape = { list: shape };
      else {
        // `Live["tool"]`
        shape = fieldsOf(this.whole(shape)).get(JSON.parse(this.tokens[this.at++]!) as string)!.of;
        this.wants("]");
      }
    }
    return shape;
  }

  private alone(): Shape {
    const token = this.tokens[this.at++] ?? "";
    if (token.startsWith('"') || ["string", "number", "boolean", "null"].includes(token)) return token;
    if (token === "true" || token === "false") return "boolean";
    if (token === "unknown") return "any";
    if (token === "(") {
      const inside = this.union();
      this.wants(")");
      return inside;
    }
    if (token === "[") {
      const row: Shape[] = [];
      while (!this.takes("]")) {
        // `[from: number, to: number]`
        if (this.tokens[this.at + 1] === ":") this.at += 2;
        row.push(this.union());
        this.takes(",");
      }
      return { row };
    }
    if (token === "{") {
      const fields: Fields = new Map();
      while (!this.takes("}")) {
        const name = this.tokens[this.at++]!;
        const maybe = this.takes("?");
        this.wants(":");
        fields.set(name, { of: this.union(), maybe });
        this.takes(";");
      }
      return { fields };
    }
    if (!/^\w+$/.test(token)) throw new Error(`nobody has taught this to read ${token}`);
    if (!this.takes("<")) return { name: token };
    const args = [this.union()];
    while (this.takes(",")) args.push(this.union());
    this.wants(">");
    return this.made(token, args[0]!, args[1] ?? "any");
  }

  private made(name: string, first: Shape, second: Shape): Shape {
    if (name === "Record") return { map: second };
    const whole = this.whole(first);
    if (name === "Partial" && typeof whole === "object" && "map" in whole) return whole;
    if (name === "Partial") return { fields: new Map([...fieldsOf(whole)].map(([key, field]) => [key, { ...field, maybe: true }])) };
    if (name === "Omit" || name === "Pick") {
      return { fields: new Map([...fieldsOf(whole)].filter(([key]) => choices(second).includes(`"${key}"`) === (name === "Pick"))) };
    }
    if (name === "Extract") {
      const [key, { of }] = [...fieldsOf(second)][0]!;
      return either(choices(whole).filter((one) => choices(of).includes(fieldsOf(one).get(key)!.of)));
    }
    throw new Error(`nobody has taught this to read ${name}<…>`);
  }
}

/** What `#[serde(…)]` says above a type or a field: the names of the rules, some with a value. */
type Rules = Map<string, string>;

interface Declared {
  file: string;
  /** Rust writes it. Otherwise it only takes it. */
  isTold: boolean;
  isStruct: boolean;
  rules: Rules;
  body: string;
}

const RULES = ["default", "flatten", "rename", "rename_all", "rename_all_fields", "skip", "skip_serializing", "skip_serializing_if", "tag", "untagged"];
/** These say how something is read, and nothing of the shape. */
const QUIET = ["deserialize_with", "other", "skip_deserializing"];

function rulesOf(attributes: string): Rules {
  const rules: Rules = new Map();
  for (const [, inside] of attributes.matchAll(/#\[serde\(([\s\S]*?)\)\]/g)) {
    for (const [, name = "", value = ""] of inside!.matchAll(/(\w+)(?: = "([^"]*)")?/g)) {
      if (![...RULES, ...QUIET].includes(name)) throw new Error(`nobody has taught this the rule serde(${name})`);
      rules.set(name, value);
    }
  }
  return rules;
}

/** `ShowCode` and `show_code` as serde writes them. */
function inCase(name: string, rule: string | undefined): string {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split("_");
  if (rule === undefined) return name;
  if (rule === "lowercase") return name.toLowerCase();
  if (rule === "snake_case") return words.join("_");
  if (rule === "kebab-case") return words.join("-");
  if (rule === "camelCase") return words.map((word, at) => (at === 0 ? word : word[0]!.toUpperCase() + word.slice(1))).join("");
  throw new Error(`nobody has taught this the case ${rule}`);
}

/** Split at the commas that stand in no brackets. */
function pieces(text: string): string[] {
  const found = [""];
  let depth = 0;
  for (const letter of text) {
    if ("([{<".includes(letter)) depth++;
    if (")]}>".includes(letter)) depth--;
    if (letter === "," && depth === 0) found.push("");
    else found[found.length - 1] += letter;
  }
  return found.map((piece) => piece.trim()).filter(Boolean);
}

/** From the bracket at `from` to the one that closes it, without both. */
function inBrackets(text: string, from: number): string {
  for (let at = from, depth = 0; at < text.length; at++) {
    if ("({[".includes(text[at]!)) depth++;
    if (")}]".includes(text[at]!) && --depth === 0) return text.slice(from + 1, at);
  }
  throw new Error("a bracket that nobody closes");
}

const PUB = String.raw`(?:pub(?:\([\w ]+\))? )?`;
const TYPE = new RegExp(String.raw`((?:^#\[[\s\S]*?\]\n)*)^${PUB}(struct|enum) (\w+)(?:<[^>{(]*>)?\s*([{(])`, "gm");
const PIECE = new RegExp(String.raw`^((?:#\[[\s\S]*?\]\s*)*)${PUB}(?:r#)?(\w+)(?:: )?\s*([\s\S]*)$`);

/** Of a field or a variant: its rules, its name, and what follows. */
function parts(piece: string): [rules: Rules, name: string, rest: string] {
  const [, attributes = "", name, rest = ""] = PIECE.exec(piece) ?? [];
  if (!name) throw new Error(`nobody has taught this to read ${piece}`);
  return [rulesOf(attributes), name, rest];
}

/** The structs and enums that serde knows. */
export class Core {
  private readonly types = new Map<string, Declared[]>();
  /** By the path of the file: what it has from others, and with a name behind it `type Answers = …`. */
  private readonly uses = new Map<string, string>();
  private readonly aliases = new Map<string, string>();

  constructor(files: (readonly [path: string, source: string])[]) {
    for (const [file, source] of files) {
      const plain = source.replace(/^\s*\/\/.*$/gm, "").replace(/^#\[cfg\(test\)\]\nmod \w+ \{[\s\S]*/m, "");
      this.uses.set(file, [...plain.matchAll(/^use [\s\S]*?;/gm)].join("\n"));
      for (const [, name, type] of plain.matchAll(/^(?:pub(?:\([\w ]+\))? )?type (\w+) = ([^;]+);/gm)) this.aliases.set(`${file} ${name}`, type!);
      for (const found of plain.matchAll(TYPE)) {
        const [whole, attributes = "", kind, name = "", opens] = found;
        const has = (what: string) => new RegExp(`derive\\([^)]*\\b${what}\\b`).test(attributes);
        if (!has("Serialize") && !has("Deserialize")) continue;
        const inside = inBrackets(plain, found.index + whole.length - 1);
        const body = opens === "(" ? `(${inside})` : inside;
        const one = { file, isTold: has("Serialize"), isStruct: kind === "struct", rules: rulesOf(attributes), body };
        this.types.set(name, [...(this.types.get(name) ?? []), one]);
      }
    }
  }

  /** `path`: a name, or a module before it. `from`: the file that speaks of it, or the end of its own path. */
  find(path: string, from: string): Declared {
    const [name = "", module = ""] = path.split("::").reverse();
    const all = this.types.get(name) ?? [];
    const uses = this.uses.get(from) ?? "";
    const isUsed = (file: string) => new RegExp(`\\b${basename(file, ".rs")}::(?:\\{[^;]*)?\\b${name}\\b`).test(uses);
    const ways = [(file: string) => basename(file, ".rs") === module, (file: string) => file.endsWith(from), isUsed, () => all.length === 1];
    const found = ways.map((is) => all.find(({ file }) => is(file))).find(Boolean);
    if (!found) throw new Error(all.length === 0 ? `serde knows no ${path}` : `there are ${all.length} of the name ${path}`);
    return found;
  }

  whole = (shape: Shape, isTold: boolean): Shape => {
    if (typeof shape !== "object" || !("name" in shape)) return shape;
    const { file, isStruct, rules, body } = this.find(shape.name, shape.from!);
    if (isStruct) return body.startsWith("(") ? this.held(body.slice(1, -1), file) : { fields: this.fields(body, rules, file, isTold) };
    const tag = rules.get("tag");
    const ofAll = rules.get("rename_all_fields");
    return either(
      pieces(body).map((piece): Shape => {
        const [own, variant, inside] = parts(piece);
        if (own.has("skip")) return { one: [] };
        const word = own.get("rename") ?? inCase(variant, rules.get("rename_all"));
        const isBare = inside === "" || inside.startsWith("=");
        if (isBare && !tag) return `"${word}"`;
        const above: Rules = own.has("rename_all") || !ofAll ? own : new Map([["rename_all", ofAll]]);
        const of = inside.startsWith("{") ? { fields: this.fields(inside.slice(1, -1), above, file, isTold) } : this.held(inside.slice(1, -1), file);
        if (tag) return { fields: new Map([[tag, { of: `"${word}"`, maybe: false }], ...(isBare ? [] : fieldsOf(this.whole(of, isTold)))]) };
        return rules.has("untagged") ? of : { fields: new Map([[word, { of, maybe: false }]]) };
      }),
    );
  };

  /** What stands in round brackets. */
  private held(text: string, file: string): Shape {
    const row = pieces(text).map((type) => this.type(type.replace(/^pub(\([\w ]+\))? /, ""), file));
    return row.length === 1 ? row[0]! : { row };
  }

  private fields(body: string, above: Rules, file: string, isTold: boolean): Fields {
    const fields: Fields = new Map();
    for (const piece of pieces(body)) {
      const [own, name, type] = parts(piece);
      if (own.has("skip") || (isTold && own.has("skip_serializing"))) continue;
      const of = this.type(type, file);
      const isOption = choices(of).includes("null");
      if (own.has("flatten")) {
        // One of several: what not all of them have may be missing.
        const all = choices(this.whole(without(of, "null"), isTold)).map((one) => fieldsOf(this.whole(one, isTold)));
        for (const key of new Set(all.flatMap((one) => [...one.keys()]))) {
          const here = all.flatMap((one) => one.get(key) ?? []);
          const maybe = isOption || here.length < all.length || here.some((field) => field.maybe);
          fields.set(key, { of: either(here.map((field) => field.of)), maybe });
        }
        continue;
      }
      const maybe = isTold ? own.has("skip_serializing_if") : isOption || own.has("default") || above.has("default");
      fields.set(own.get("rename") ?? inCase(name, above.get("rename_all")), { of: maybe ? without(of, "null") : of, maybe });
    }
    return fields;
  }

  private type(text: string, file: string): Shape {
    const type = text.trim().replace(/^&(?:'\w+ )?(?:mut )?/, "").replace(/,$/, "");
    if (/^[iuf](8|16|32|64|128|size)$/.test(type)) return "number";
    if (/^(String|str|char|PathBuf|Path|Timestamp|Cow<.*, str>)$/.test(type)) return "string";
    if (type === "bool") return "boolean";
    if (/^(serde_json::)?(Value|Map<.*>)$/.test(type)) return "any";
    if (type.startsWith("(")) return { row: pieces(type.slice(1, -1)).map((inside) => this.type(inside, file)) };
    if (type.startsWith("[")) {
      const [of = "", many] = type.slice(1, -1).split("; ");
      return many ? { row: Array.from({ length: Number(many) }, () => this.type(of, file)) } : { list: this.type(of, file) };
    }
    const [, path = type, inside = ""] = /^([\w:]+)<([\s\S]*)>$/.exec(type) ?? [];
    const args = pieces(inside).filter((one) => !one.startsWith("'"));
    const name = path.split("::").at(-1)!;
    if (name === "Option") return either([this.type(args[0]!, file), "null"]);
    if (["Box", "Arc"].includes(name)) return this.type(args[0]!, file);
    if (["Vec", "HashSet", "BTreeSet"].includes(name)) return { list: this.type(args[0]!, file) };
    if (["HashMap", "BTreeMap"].includes(name)) return { map: this.type(args[1]!, file) };
    const alias = this.aliases.get(`${file} ${name}`);
    return alias ? this.type(alias, file) : { name: path, from: file };
  }
}

/** Objects by the word that says which one it is, as in `{ kind: "user", … }`, or by their only field. Empty when nothing says so. */
function byMark(all: Shape[]): Map<string, Fields> {
  const objects = all.flatMap((shape) => (typeof shape === "object" && "fields" in shape ? [shape.fields] : []));
  if (objects.length < 2) return new Map();
  const words = (fields: Fields, name: string) => choices(fields.get(name)?.of ?? "any").map(said).filter((one) => one.startsWith('"'));
  const mark = [...objects[0]!.keys()].find((name) => objects.every((fields) => words(fields, name).length > 0));
  if (mark === undefined && objects.some((fields) => fields.size !== 1)) return new Map();
  const rest = (fields: Fields): Fields => new Map([...fields].filter(([name]) => name !== mark));
  return new Map(objects.flatMap((fields) => (mark ? words(fields, mark) : [...fields.keys()]).map((word) => [word, rest(fields)] as const)));
}

/** Lays both side by side: what is different, by the shape and the field. */
export function compare(page: Page, core: Core): string[] {
  const differences = new Set<string>();
  const compared = new Set<string>();
  const met = new Set<string>();
  const differs = (place: string, what: string) => {
    if (!(place in MEANT)) differences.add(`${place}: ${what}`);
  };

  /** `isTold`: Rust says it and the page listens. Otherwise it is the other way round. */
  function both(where: string, here: Shape, there: Shape, isTold: boolean): void {
    let place = where;
    if (typeof here === "object" && "name" in here) {
      place = here.name;
      met.add(place);
      const pair = `${place} ${JSON.stringify(there)} ${isTold}`;
      if (place in ONLY_HERE || compared.has(pair)) return;
      compared.add(pair);
    }
    const ours = all(here, page.whole);
    const theirs = all(there, (one) => core.whole(one, isTold));
    if (ours.includes("any") || theirs.includes("any")) return;
    if (ours.length !== 1 || theirs.length !== 1) return several(place, ours, theirs, isTold);
    const [own, foreign] = [ours[0]!, theirs[0]!];
    if (typeof own === "object" && typeof foreign === "object") {
      if ("list" in own && "list" in foreign) return both(place, own.list, foreign.list, isTold);
      if ("list" in own && "row" in foreign) return foreign.row.forEach((one) => both(place, own.list, one, isTold));
      if ("map" in own && "map" in foreign) return both(place, own.map, foreign.map, isTold);
      if ("fields" in own && "fields" in foreign) return fields(place, own.fields, foreign.fields, isTold);
      if ("row" in own && "row" in foreign && own.row.length === foreign.row.length) {
        return own.row.forEach((one, at) => both(place, one, foreign.row[at]!, isTold));
      }
    } else if (own === foreign || areWords([own, foreign])) return;
    differs(place, `${said(own)} on the page and ${said(foreign)} in Rust`);
  }

  /** Where one side takes any words, the other one may name them. */
  const areWords = (some: Shape[]) => some.includes("string") && some.every((one) => typeof one === "string" && /^("|string$)/.test(one));

  function all(shape: Shape, whole: (shape: Shape) => Shape): Shape[] {
    if (typeof shape === "object" && "name" in shape && !shape.from) met.add(shape.name);
    return choices(whole(shape)).flatMap((one) => (typeof one === "object" && "name" in one ? all(one, whole) : [one]));
  }

  function fields(place: string, ours: Fields, theirs: Fields, isTold: boolean) {
    for (const [name, { of, maybe }] of theirs) {
      const [at, own] = [`${place}.${name}`, ours.get(name)];
      if (!own) {
        if (isTold) differs(at, "Rust says it, and the page has never heard of it");
        else if (!maybe) differs(at, "Rust wants it, and the page never says it");
        continue;
      }
      if (isTold ? own.maybe !== maybe : own.maybe && !maybe) differs(at, `may be missing ${maybe ? "in Rust" : "on the page"} only`);
      both(at, own.of, of, isTold);
    }
    for (const name of ours.keys()) {
      if (theirs.has(name)) continue;
      differs(`${place}.${name}`, isTold ? "the page waits for it, and nobody in Rust says it" : "the page says it, and nobody in Rust listens");
    }
  }

  function several(place: string, ours: Shape[], theirs: Shape[], isTold: boolean) {
    const [own, foreign] = [byMark(ours), byMark(theirs)];
    const byWord = own.size > 0 && foreign.size > 0;
    for (const word of byWord ? new Set([...own.keys(), ...foreign.keys()]) : []) {
      const at = `${place}(${word.replaceAll('"', "")})`;
      if (own.has(word) && foreign.has(word)) fields(at, own.get(word)!, foreign.get(word)!, isTold);
      else differs(at, `only ${own.has(word) ? "the page" : "Rust"} knows it`);
    }
    const larger = (some: Shape[]) => some.filter((one) => typeof one === "object" && !(byWord && "fields" in one));
    const [one, other] = [larger(ours), larger(theirs)];
    if (one.length === 1 && other.length === 1) both(place, one[0]!, other[0]!, isTold);
    else if (one.length + other.length > 0) differs(place, `${ours.map(said).join(" | ")} on the page and ${theirs.map(said).join(" | ")} in Rust`);
    // What stands on one side alone. Nothing at all may be taken for whatever is not said.
    const only = (some: Shape[], others: Shape[]) =>
      some.filter((what) => typeof what === "string" && !others.includes(what) && !others.some((word) => areWords([what, word])));
    for (const what of only(theirs, ours)) if (isTold || what !== "null") differs(place, `only Rust knows ${said(what)}`);
    for (const what of only(ours, theirs)) differs(place, `only the page knows ${said(what)}`);
  }

  const nowhere = new Map<string, string>();
  for (const name of page.types.keys()) {
    if (name in ONLY_HERE) continue;
    const places = (ELSEWHERE[name] ?? `- ${name}`).split(" + ").map((one) => one.split(" ") as [file: string, name: string]);
    try {
      const found = places.map(([file, name]) => ({ name, ...core.find(name, file) }));
      both(name, { name }, either(found.map(({ name, file }) => ({ name, from: file }))), found[0]!.isTold);
    } catch (problem) {
      nowhere.set(name, (problem as Error).message);
    }
  }
  // Nobody has to say where the partner is of what stands inside of another shape: it was compared there.
  for (const [name, problem] of nowhere) if (!met.has(name) || !problem.startsWith("serde knows no")) differences.add(`${name}: ${problem}`);
  return [...differences];
}

export function contract(): [Page, Core] {
  const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
  const files = ["crates/core/src", "apps/server/src"].flatMap((folder) =>
    readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" }).map((path) => join(folder, path)),
  );
  const rust = files.filter((path) => path.endsWith(".rs")).map((path) => [path, read(path)] as const);
  return [new Page(read("web/src/api/types.ts")), new Core(rust)];
}

if (import.meta.main) {
  const [page, core] = contract();
  const differences = compare(page, core);
  const all = `${page.types.size} shapes are the same on both sides.`;
  console.log(differences.length === 0 ? all : `${differences.join("\n")}\n\n${differences.length} to correct.`);
  process.exitCode = differences.length === 0 ? 0 : 1;
}
