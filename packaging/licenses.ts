// The licenses of everything that is built into the app: the crates of the service and the app, and the packages of the page. Run
// by bundle.sh with the folder of the page's packages in place: node packaging/licenses.ts > LICENSES.txt
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = join(import.meta.dirname, "..");
// Through a shell: some of these programs are only scripts that a shell understands.
const ask = (command: string, cwd = root) =>
  JSON.parse(execFileSync("/bin/sh", ["-c", command], { cwd, encoding: "utf8", maxBuffer: 1 << 28 }));

interface Part {
  name: string;
  license: string;
  folder: string;
}

interface Crates {
  packages: { id: string; name: string; version: string; license: string | null; license_file: string | null; manifest_path: string; source: string | null }[];
  resolve: { nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[] };
}

/** Everything that the app and its helper are linked with, without what is only needed to build or to test them. */
function crates(): Part[] {
  const known: Crates = ask("cargo metadata --format-version 1 --locked --filter-platform aarch64-apple-darwin");
  const packages = new Map(known.packages.map((one) => [one.id, one]));
  const nodes = new Map(known.resolve.nodes.map((one) => [one.id, one]));
  const seen = new Set<string>();
  const walk = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const { pkg, dep_kinds } of nodes.get(id)?.deps ?? []) if (dep_kinds.some(({ kind }) => kind === null)) walk(pkg);
  };
  for (const program of ["gorynych-mac", "gorynych-draw", "gorynych-stay"]) walk(known.packages.find(({ name }) => name === program)!.id);
  return [...seen]
    .map((id) => packages.get(id)!)
    .filter(({ source }) => source !== null)
    .map(({ name, version, license, license_file, manifest_path }) => ({
      name: `${name} ${version}`,
      license: license ?? license_file ?? "",
      folder: dirname(manifest_path),
    }));
}

function packages(): Part[] {
  const known: Record<string, { name: string; versions: string[]; paths: string[] }[]> = ask("pnpm licenses list --prod --json", join(root, "web"));
  return Object.entries(known).flatMap(([license, all]) =>
    all.flatMap(({ name, versions, paths }) => paths.map((folder, n) => ({ name: `${name} ${versions[n] ?? versions[0]}`, license, folder }))),
  );
}

/** The files with the words, as authors call them. */
function wordsOf(folder: string): string[] {
  const files = readdirSync(folder, { withFileTypes: true }).filter((file) => file.isFile());
  const licenses = files.filter(({ name }) => /^(licen[cs]e|copying|notice|unlicense)/i.test(name));
  return licenses.map(({ name }) => readFileSync(join(folder, name), "utf8").replaceAll("\r\n", "\n").trim());
}

const parts = [...crates(), ...packages()].sort((a, b) => a.name.localeCompare(b.name, "en"));
const nameless = parts.filter(({ license }) => !license);
if (nameless.length > 0) throw new Error(`no license: ${nameless.map(({ name }) => name).join(", ")}`);

/** Many share the same words to the letter. */
const byWords = new Map<string, string[]>();
for (const { name, folder } of parts) for (const words of wordsOf(folder)) byWords.set(words, [...(byWords.get(words) ?? []), name]);

console.log("What is built into this app and comes from others, and its licenses.\n");
for (const { name, license } of parts) console.log(`${name}: ${license}`);
for (const [words, names] of byWords) console.log(`\n${"=".repeat(80)}\n${names.join(", ")}\n\n${words}`);
