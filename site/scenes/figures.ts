import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { build } from "esbuild";

/** The companions as the app draws them, by its own code and without a browser. */

const WEB = join(import.meta.dirname, "../../web");

export const poses = ["works", "needed", "done", "sleeps", "spent"] as const;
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

export async function figuresOf(who: readonly string[]): Promise<Figures> {
  const folder = await mkdtemp(join(tmpdir(), "figures-"));
  try {
    const out = join(folder, "figures.mjs");
    const { outputFiles } = await build({
      stdin: { contents: entry(who), resolveDir: WEB, loader: "tsx" },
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
    const { figures } = (await import(pathToFileURL(out).href)) as { figures: Figures };
    return figures;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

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
