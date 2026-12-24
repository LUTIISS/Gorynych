import type { RootContent } from "hast";

/** What a piece of a program is, as far as a colour goes. */
export type Tone = "word" | "string" | "number" | "name" | "type" | "note" | "added" | "removed";

export type Piece = string | [tone: Tone, text: string];

/** The names that highlight.js gives, by their first word. */
const tones: Record<string, Tone> = {
  keyword: "word",
  operator: "word",
  "selector-tag": "word",
  section: "name",
  title: "name",
  function: "name",
  "selector-id": "name",
  "selector-class": "name",
  name: "name",
  attr: "type",
  attribute: "type",
  property: "type",
  type: "type",
  built_in: "type",
  class: "type",
  "selector-attr": "type",
  "selector-pseudo": "type",
  "template-tag": "type",
  meta: "type",
  string: "string",
  regexp: "string",
  symbol: "string",
  char: "string",
  link: "string",
  number: "number",
  literal: "number",
  variable: "number",
  "template-variable": "number",
  comment: "note",
  quote: "note",
  doctag: "note",
  addition: "added",
  deletion: "removed",
};

/** A tree of coloured pieces as lines: a text that goes over several lines has its colour in each of them. */
export function linesOf(nodes: readonly RootContent[]): Piece[][] {
  const lines: Piece[][] = [[]];
  const walk = (all: readonly RootContent[], tone: Tone | undefined) => {
    for (const node of all) {
      if (node.type === "text") {
        node.value.split("\n").forEach((piece, place) => {
          if (place > 0) lines.push([]);
          if (piece) lines.at(-1)!.push(tone ? [tone, piece] : piece);
        });
      } else if (node.type === "element") {
        const names = Array.isArray(node.properties.className) ? node.properties.className : [];
        const [first] = names.map((name) => tones[String(name).replace(/^hljs-/, "")]).filter((one) => one !== undefined);
        walk(node.children, first ?? tone);
      }
    }
  };
  walk(nodes, undefined);
  return lines;
}

const languages: Record<string, string> = {
  bash: "bash", sh: "bash", zsh: "bash", fish: "bash", bat: "bash", c: "c", h: "cpp", cc: "cpp", cpp: "cpp", cxx: "cpp", hpp: "cpp",
  cs: "csharp", css: "css", dart: "dart", diff: "diff", patch: "diff", go: "go", gql: "graphql", graphql: "graphql", conf: "ini",
  editorconfig: "ini", ini: "ini", toml: "ini", lock: "ini", java: "java", gradle: "java", cjs: "javascript", js: "javascript",
  jsx: "javascript", mjs: "javascript", json: "json", json5: "json", jsonc: "json", jsonl: "json", map: "json", ndjson: "json",
  webmanifest: "json", ipynb: "json", kt: "kotlin", kts: "kotlin", less: "less", lua: "lua", m: "objectivec", mm: "objectivec", php: "php", py: "python",
  r: "r", rb: "ruby", rs: "rust", scala: "scala", sass: "scss", scss: "scss", prisma: "graphql", proto: "graphql", sql: "sql",
  swift: "swift", strings: "swift", cts: "typescript", mts: "typescript", ts: "typescript", tsx: "typescript", astro: "xml", htm: "xml",
  html: "xml", plist: "xml", svelte: "xml", svg: "xml", vue: "xml", xhtml: "xml", xml: "xml", xsd: "xml", xsl: "xml", yaml: "yaml",
  yml: "yaml",
};

const byName: Record<string, string> = { Dockerfile: "dockerfile", Makefile: "makefile", Justfile: "makefile" };

/** Undefined for a language that is not told apart. It is read all the same, in one colour. */
export function languageOf(name: string): string | undefined {
  const end = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return byName[name] ?? (["Gemfile", "Podfile", "Rakefile", "Brewfile"].includes(name) ? "ruby" : languages[end]);
}
