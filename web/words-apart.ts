import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { normalizePath, parseAst, type Plugin } from "vite";

/**
 * The words of the page stand in two long files, as people write them: src/text/ru.ts and en.ts. That is a third of the whole script, and the first
 * screen says a sixth of it. So the build makes a module of every line, like `text.setup.title`. Then the bundler sees which script says it, and lays
 * it there. Whoever writes a line, or says one, need not think of that.
 */

const TEXT = normalizePath(join(import.meta.dirname, "src/text"));
const APART = `${TEXT}/apart/`;
/** The modules are files that are nowhere: "apart/line/setup.title.ts" */
const piece = (kind: "all" | "part" | "line" | "helpers" | "searched" | Language, name: string) => `${APART}${kind}/${name}.ts`;

const languages = ["ru", "en"] as const;
type Language = (typeof languages)[number];

/** A piece of a program. The parser knows more kinds of them than are worth to be told apart here. */
type Node = any;

/** What a language says, by part and line. The words that stand outside of all parts, like `modeNames`, are the lines of this one. */
const BESIDE = "beside";

interface Apart {
  /** The source of every line. */
  parts: Map<string, Map<string, string>>;
  /** What lines are made with: the imports of the file, like `plural`, and the source of what it has made for them, like `list`. */
  imports: string;
  helpers: Map<string, string>;
}

export function takeApart(source: string, language: Language): Apart {
  const from = ({ start, end }: Node) => source.slice(start, end);
  const linesOf = (object: Node): [name: string, said: Node][] => {
    // Behind it may stand "as const".
    if (object.expression) return linesOf(object.expression);
    return object.properties.map((one: Node) => {
      if (one.type !== "Property" || one.computed) throw new Error(`Only "name: words" can be taken apart, and in ${language}.ts stands: ${from(one)}`);
      return [one.key.name ?? one.key.value, one.value];
    });
  };

  const imports: string[] = [];
  const made = new Map<string, Node>();
  for (const node of parseAst(source, { lang: "ts" }).body as Node[]) {
    if (node.type === "ImportDeclaration" && node.importKind !== "type") imports.push(from(node));
    for (const { id, init } of (node.declaration ?? node).declarations ?? []) made.set(id.name, init);
  }
  const sourceOf = (all: [string, Node][]) => new Map(all.map(([name, said]) => [name, from(said)]));
  const whole = linesOf(made.get(language));
  const parts = new Map([[BESIDE, sourceOf(whole.filter(([name]) => name !== "text"))]]);
  // In Russian they were made above it, and here is only their name.
  const text = made.get("text") ?? new Map(whole).get("text");
  for (const [part, lines] of linesOf(text)) parts.set(part, sourceOf(linesOf(lines)));

  for (const name of [language, "text"]) made.delete(name);
  return { parts, imports: imports.join("\n"), helpers: sourceOf([...made]) };
}

const makingOf = ({ imports, helpers }: Apart) => [imports, ...[...helpers].map(([name, made]) => `export const ${name} = ${made};`)].join("\n");

/** Every piece of a program, with the one that it stands in. */
function* walk(node: Node, parent?: Node): Generator<[node: Node, parent: Node]> {
  if (Array.isArray(node)) for (const one of node) yield* walk(one, parent);
  if (!node?.type) return;
  yield [node, parent];
  for (const inside of Object.values(node)) if (typeof inside === "object") yield* walk(inside, node);
}

/** Wherever a name stands for what it was given to. `words` in `draft.words` and in `{ words: 1 }` is another thing. */
const usesOf = (name: string, within: Node) =>
  [...walk(within)].filter(
    ([node, parent]) => node.type === "Identifier" && node.name === name && (parent.computed || parent.shorthand || (parent.property !== node && parent.key !== node)),
  );

/** `words` in `words.title`, and not in `words[title]`. */
const isBeforeALine = ([node, parent]: [node: Node, parent: Node]) => parent.type === "MemberExpression" && parent.object === node && !parent.computed;

/**
 * `const words = text.bounds;` takes a whole part along, for all the bundler can tell. So where such a name only ever stands before a line, it is
 * written out: `words.title` becomes `text.bounds.title`. Where it is handed on, or is the name of something else as well, everything stays.
 */
export function writtenOut(source: string): string {
  const program = parseAst(source);
  if (!usesOf("text", program).every((use) => isBeforeALine(use) || use[1].type === "ImportSpecifier")) return source;
  const edits: [from: number, to: number, instead: string][] = [];
  for (const [node, block] of walk(program)) {
    const [made] = node.type === "VariableDeclaration" && node.declarations.length === 1 ? node.declarations : [];
    const part = made?.init?.type === "MemberExpression" && made.init.object.name === "text" && !made.init.computed && made.init.property.name;
    if (!part || made.id.type !== "Identifier" || !Array.isArray(block.body)) continue;
    const uses = usesOf(made.id.name, block).filter(([one]) => one !== made.id);
    if (!uses.every(isBeforeALine)) continue;
    edits.push([node.start, node.end, ""]);
    for (const [{ start, end }] of uses) edits.push([start, end, `text.${part}`]);
  }
  // From the end, so that the places before it stay where they are.
  return edits.toSorted(([a], [b]) => b - a).reduce((out, [from, to, instead]) => out.slice(0, from) + instead + out.slice(to), source);
}

export function wordsApart(): Plugin {
  const read = (file: string) => readFile(join(TEXT, file), "utf8");
  const reading = new Map<Language, Promise<Apart>>();
  const apart = (language: Language) => {
    if (!reading.has(language)) reading.set(language, read(`${language}.ts`).then((source) => takeApart(source, language)));
    return reading.get(language)!;
  };

  /** What stands in a piece, by the names that were given to it above. */
  async function sourceOf(kind: string, name: string): Promise<string> {
    const { parts } = await apart("ru");
    switch (kind) {
      case "all":
        return [...parts.keys()].map((part) => `export * as ${part} from "${piece("part", part)}";`).join("\n");
      case "part":
        return [...parts.get(name)!.keys()].map((line) => `export { line as ${line} } from "${piece("line", `${name}.${line}`)}";`).join("\n");
      case "line":
        return `import { language } from "@/lib/language";
          import ru from "${piece("ru", name)}";
          import en from "${piece("en", name)}";
          export const line = language === "en" ? en : ru;`;
      case "helpers":
        return makingOf(await apart(name as Language));
      case "searched":
        return searched(name as Language);
      default: {
        const [{ parts, imports, helpers }, [part, line]] = [await apart(kind as Language), name.split(".") as [string, string]];
        return `${imports}
          import { ${[...helpers.keys()].join(", ")} } from "${piece("helpers", kind)}";
          export default ${parts.get(part)!.get(line)};`;
      }
    }
  }

  /** Of a whole language only the lines that settings/find.ts speaks of. */
  async function searched(language: Language): Promise<string> {
    const [whole, search] = [await apart(language), await read("../settings/find.ts")];
    const parts = [...whole.parts].map(([part, lines]) => {
      const said = [...lines].filter(([line]) => search.includes(`${part}.${line}`));
      return `${part}: { ${said.map(([line, words]) => `${line}: ${words}`).join(", ")} }`;
    });
    return `${makingOf(whole)}\nexport const ${language} = { text: { ${parts.join(", ")} } };`;
  }

  return {
    name: "words-apart",
    apply: "build",
    enforce: "pre",
    resolveId: { filter: { id: /\/src\/text\/apart\// }, handler: (id) => id },
    load: {
      filter: { id: /\/src\/text\// },
      async handler(id) {
        const [kind, name] = id.startsWith(APART) ? id.slice(APART.length, -".ts".length).split("/") : [];
        let code: string;
        if (kind && name) code = await sourceOf(kind, name);
        else if (id === `${TEXT}/words.ts`) code = `export * as text from "${piece("all", "text")}";\nexport * from "${piece("part", BESIDE)}";`;
        else if (id === `${TEXT}/both.ts`) code = `${languages.map((one) => `import { ${one} } from "${piece("searched", one)}";`).join("\n")}\nexport const allWords = { ${languages.join(", ")} };`;
        else return undefined;
        // None of them does anything by itself. So whoever says one line does not get its neighbours.
        return { code, moduleType: "ts", moduleSideEffects: false };
      },
    },
    transform: {
      // Behind the others, when there are no types left in it.
      order: "post",
      filter: { id: /\/src\/(?!text\/).+\.tsx?$/, code: /\bconst \w+ = text\.\w+;/ },
      handler: (source) => ({ code: writtenOut(source), map: null }),
    },
    generateBundle(_, files) {
      const all = Object.values(files).find((file) => file.type === "chunk" && file.moduleIds.includes(piece("all", "text")));
      if (all) this.error(`Somebody takes all words of the page at once, so all of them come with ${all.fileName}. Look for "= text;" and "(text)": only lines may be said, like text.setup.title.`);
    },
  };
}
