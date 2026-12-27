import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { build } from "esbuild";

/** The companions and the small signs as the app draws them, and names that it gives, by its own code and without a browser. */

const WEB = join(import.meta.dirname, "../../web");

export const poses = ["works", "needed", "done", "sleeps", "spent", "sits", "rests"] as const;
export type Pose = (typeof poses)[number];
export type Figures = Record<string, Record<Pose, string>>;

const entry = (who: readonly string[]) => `
  import { renderToStaticMarkup } from "react-dom/server";
  import { createElement } from "react";
  import { Figure } from "@/companion/figure";
  const atWork = { works: { claude: "writes", codex: "thinks", antigravity: "works" }, needed: { claude: "waits" } };
  export const figures = Object.fromEntries(${JSON.stringify(who)}.map((who) => [
    who,
    Object.fromEntries(${JSON.stringify(poses)}.map((pose) => [
      pose,
      renderToStaticMarkup(createElement(Figure, { who, pose, busy: pose === "works", atWork: atWork[pose], className: "h-12" })),
    ])),
  ]));
`;

/** Runs a piece of the app here, and gives what it calls by that name. */
async function madeBy<T>(contents: string, name: string): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "figures-"));
  try {
    const out = join(folder, "made.mjs");
    const { outputFiles } = await build({
      stdin: { contents, resolveDir: WEB, loader: "tsx" },
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"' },
      alias: { "@": join(WEB, "src") },
      banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
    });
    await writeFile(out, outputFiles[0]!.contents);
    return ((await import(pathToFileURL(out).href)) as Record<string, T>)[name]!;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export const figuresOf = (who: readonly string[]) => madeBy<Figures>(entry(who), "figures");

/** The same signs that the app has, for the desktop around the companion. */
export const signsOf = (names: readonly string[]) =>
  madeBy<Record<string, string>>(
    `
  import { renderToStaticMarkup } from "react-dom/server";
  import { createElement } from "react";
  import * as all from "lucide-react";
  export const signs = Object.fromEntries(${JSON.stringify(names)}.map((name) => [name, renderToStaticMarkup(createElement(all[name]))]));
`,
    "signs",
  );

/** What the app would call the branch of each of these tasks. */
export const branchesOf = (tasks: readonly { number: number; title: string }[]) =>
  madeBy<string[]>(
    `import { branchFor } from "@/task/where"; export const names = ${JSON.stringify(tasks)}.map((task) => branchFor(task, []));`,
    "names",
  );

/** How their parts move and what colours some of them have by name, in the words of the app. */
export async function stylesOfFigures(figures: Figures): Promise<string> {
  const css = await readFile(join(WEB, "src/index.css"), "utf8");
  const html = JSON.stringify(figures);
  const used = (what: RegExp) => [...new Set(html.match(what))].sort();
  const valueOf = (token: string) => {
    const [, value] = new RegExp(`--${token}: ([^;]+);`).exec(css) ?? [];
    if (!value) throw new Error(`--${token} is not in the styles`);
    return value;
  };
  const out: string[] = [];
  for (const name of used(/(?<=\bfill-)(claude|codex|antigravity|fire|heat|muted-foreground)\b/g)) {
    const value = valueOf(`color-${name}`);
    const [, day, night] = /^light-dark\(([^,]+), ([^)]+)\)$/.exec(value) ?? [];
    out.push(`.fill-${name}{fill:${night ?? value}}`);
    if (day) out.push(`[data-time="day"] .fill-${name},:host([data-time="day"]) .fill-${name}{fill:${day}}`);
  }
  for (const name of used(/animate-[a-z-]+/g)) {
    const value = valueOf(name);
    const motion = value.split(" ")[0]!;
    const [, steps] = new RegExp(`@keyframes ${motion} (\\{[^]*?\\n  \\})`).exec(css) ?? [];
    out.push(`.${name}{animation:${value.replace("var(--ease-out)", "cubic-bezier(0.22, 0.8, 0.3, 1)")}}`, `@keyframes ${motion}${steps!.replace(/\s*\n\s*/g, "")}`);
  }
  // Rules that stand in the names of classes themselves: "[transform-origin:14px_56px]"
  for (const name of used(/\[transform-[a-z]+:[^\]" ]+\]/g)) {
    out.push(`.${name.replace(/[[\]:]/g, "\\$&")}{${name.slice(1, -1).replaceAll("_", " ")}}`);
  }
  return out.join("");
}
