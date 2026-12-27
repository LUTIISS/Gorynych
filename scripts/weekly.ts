// What has changed elsewhere since last week, and whether something here breaks of it: the newest `claude` and `codex` with the tests that
// start the real ones, and what is known by now about the packages that we take from others. On GitHub it runs every Monday
// (.github/workflows/weekly.yml), and by hand: node scripts/weekly.ts programs | packages | tunnel
//
// Nobody signs in and nobody's limits are spent: the model only pretends (crates/core/tests/common/real.rs). What is red is said first, each in
// one line with its name, its version and the test. Everything that was said on the way comes after that.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");

/** One thing that was looked at. */
export interface Look {
  /** What comes from elsewhere, with its version: "codex 0.180.0". */
  what: string;
  /** The test, or where it is used here. */
  where: string;
  /** Why it is red. Nothing: all is well. */
  why?: string;
  /** Good to know, and nobody has to get up for it. */
  isOnlySaid?: boolean;
  /** Everything that was said, for whoever wants to know more. */
  log?: string;
}

interface Said {
  /** Its answer alone, and with everything it has said about it. */
  answer: string;
  text: string;
  isWell: boolean;
}

/** `patience` in minutes. Whoever takes longer is ended, and that is red. */
function ask(program: string, words: string[], { folder = ROOT, patience = 10, more = {} as Record<string, string> } = {}): Said {
  // Through a shell: pnpm is a file that only a shell knows how to start.
  const { stdout, stderr, status, error } = spawnSync("/bin/sh", ["-c", 'exec "$@"', "sh", program, ...words], {
    cwd: folder,
    env: { ...process.env, ...more },
    encoding: "utf8",
    timeout: patience * 60_000,
    killSignal: "SIGKILL",
    maxBuffer: 1 << 28,
  });
  const isLate = error && "code" in error && error.code === "ETIMEDOUT";
  if (error && !isLate) throw error;
  if (status === 127) throw new Error(`${program} is not here`);
  const late = isLate ? `\n${program} was ended, it took more than ${patience} minutes\n` : "";
  return { answer: stdout, text: `${stdout}${late}${stderr}`, isWell: status === 0 };
}

/** Nothing is known against any of them, and that is told as well: somebody has looked. */
const orWell = (what: string, looks: Look[]): Look[] => (looks.length > 0 ? looks : [{ what, where: "nothing is known" }]);

const lastWords = (text: string) => text.trim().split("\n").slice(-3).join(" ").trim();
/** One line that is not longer than anybody reads. */
const short = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 300 ? `${line.slice(0, 299)}…` : line;
};

/** Why a test of Rust is red: what stands behind the first "panicked at", without the note about a trace. */
export function whyOfRust(text: string): string {
  const [, , after = ""] = /panicked at ([^\n]*):\n([\s\S]*)/.exec(text) ?? [];
  const words = after.split(/\n(?:note: run with|stack backtrace:)/)[0]!;
  return short(words || lastWords(text));
}

// The programs of the agents

const PACKAGES = { claude: "@anthropic-ai/claude-code", codex: "@openai/codex" };
type Program = keyof typeof PACKAGES;
/** The files of tests that start the real ones, in crates/core/tests. */
export const FILES = ["real", "real_line", "real_bounds", "real_minds"];

/** The newest of both, beside those that this Mac has. Of all the scripts that packages bring only one runs: it lays `claude` into its place. */
function fetchThem(): string {
  const place = join(process.env.RUNNER_TEMP ?? tmpdir(), "gorynych-newest");
  mkdirSync(place, { recursive: true });
  const all = Object.values(PACKAGES).map((name) => `${name}@latest`);
  const got = ask("npm", ["install", "--prefix", place, "--ignore-scripts", "--no-audit", "--no-fund", ...all]);
  if (!got.isWell) throw new Error(`npm has not brought them: ${lastWords(got.text)}`);
  const laid = ask(process.execPath, ["install.cjs"], { folder: join(place, "node_modules", PACKAGES.claude) });
  if (!laid.isWell) throw new Error(`Claude Code was not laid into its place: ${lastWords(laid.text)}`);
  return join(place, "node_modules/.bin");
}

function versionOf(place: string, program: Program): string {
  const { answer, text } = ask(join(place, program), ["--version"], { patience: 1 });
  return /\d+\.\d+\.\d+\S*/.exec(answer)?.[0] ?? `without a version (${short(text)})`;
}

/** The names of the tests, out of the list that they give themselves. */
export const testsIn = (list: string) => [...list.matchAll(/^(\S+): test$/gm)].map(([, name]) => name!);

/** A test about one of them says so with its first word. */
export const isAbout = (test: string, program: Program) => {
  const [first = ""] = test.split("_");
  return first === program || !(first in PACKAGES);
};

function* programs(): Generator<Look> {
  const place = process.env.GORYNYCH_REAL ?? fetchThem();
  const tests = FILES.flatMap((file) => {
    const list = ask("cargo", ["test", "-p", "gorynych-core", "--test", file, "--", "--ignored", "--list"], { patience: 45 });
    if (!list.isWell) throw new Error(`the tests cannot be built: ${short(/^error.*(\n.*){0,3}/m.exec(list.text)?.[0] ?? lastWords(list.text))}`);
    return testsIn(list.text).map((name) => ({ file, name }));
  });
  for (const program of Object.keys(PACKAGES) as Program[]) {
    const what = `${program} ${versionOf(place, program)}`;
    for (const { file, name } of tests.filter(({ name }) => isAbout(name, program))) {
      // Each in a process of its own: they set the programs for all of it.
      const words = ["test", "-p", "gorynych-core", "--test", file, name, "--", "--ignored", "--exact", "--nocapture"];
      const { text, isWell } = ask("cargo", words, { more: { GORYNYCH_REAL: place, GORYNYCH_REAL_ONLY: program } });
      yield { what, where: `${file}, ${name}`, why: isWell ? undefined : whyOfRust(text), log: text };
    }
  }
}

// Packages from others

interface OfCargo {
  vulnerabilities: { list: Advice[] };
  warnings: Record<string, Advice[]>;
}

interface Advice {
  advisory: { id: string; title: string; url: string | null } | null;
  package: { name: string; version: string };
  versions?: { patched: string[] } | null;
}

/** What `cargo audit --json` says. A crate that nobody looks after any more is no hole. */
export function ofCargo(said: OfCargo): Look[] {
  const look = ({ advisory, package: { name, version }, versions }: Advice): Look => {
    const well = versions?.patched.length ? `, well since ${versions.patched.join(", ")}` : "";
    const why = advisory ? `${advisory.title} (${advisory.id}${well})` : "it was taken back by whoever has made it";
    return { what: `${name} ${version}`, where: "Cargo.lock", why };
  };
  const warnings = Object.values(said.warnings).flat();
  return [...said.vulnerabilities.list.map(look), ...warnings.map((one) => ({ ...look(one), isOnlySaid: true }))];
}

interface OfPnpm {
  advisories: Record<
    string,
    {
      title: string;
      module_name: string;
      patched_versions: string;
      github_advisory_id: string;
      findings: { version: string; dev: boolean }[];
    }
  >;
}

/** What `pnpm audit --json` says. What only builds and tests the page never comes to a person. */
export function ofPnpm(folder: string, said: OfPnpm): Look[] {
  return Object.values(said.advisories).flatMap(({ title, module_name, patched_versions, github_advisory_id, findings }) =>
    findings.map(({ version, dev }) => ({
      what: `${module_name} ${version}`,
      where: `${folder}/pnpm-lock.yaml`,
      why: `${title} (${github_advisory_id}, well since ${patched_versions})`,
      isOnlySaid: dev,
    })),
  );
}

/** Both end in the same way when they have found something and when they could not look. Only then there is no answer. */
function audited<T>(program: string, folder = ROOT): T {
  const { answer, text } = ask(program, ["audit", "--json"], { folder });
  try {
    return JSON.parse(answer) as T;
  } catch {
    throw new Error(`${program} audit knows nothing: ${short(lastWords(text))}`);
  }
}

interface OfOsv {
  vulns?: { id: string; summary?: string; details?: string }[];
}

/** What was looked at already and does not reach us, with the reason. The line goes with the version that it is about. */
const KNOWN: Record<string, string> = {
  "CVE-2026-150756": "its server reads before a sound when somebody asks for a negative beginning. Ours has no server and begins at the beginning",
};

/** What https://osv.dev says of a program that is fetched by its commit and that no tool of a language knows. */
export function ofOsv(what: string, where: string, { vulns = [] }: OfOsv): Look[] {
  return vulns.map(({ id, summary, details }) => ({
    what,
    where,
    why: KNOWN[id] ? `${id} is known: ${KNOWN[id]}` : `${short(summary ?? details ?? "")} (${id})`,
    isOnlySaid: id in KNOWN,
  }));
}

function whisper(): Look[] {
  const where = "packaging/macos/ear.sh";
  const [, commit, version] = /^commit=([0-9a-f]{40}) # (\S+)$/m.exec(readFileSync(join(ROOT, where), "utf8")) ?? [];
  if (!commit) throw new Error(`${where} does not say any more which whisper.cpp it takes`);
  const { answer, text } = ask("curl", ["-sS", "--max-time", "60", "-d", JSON.stringify({ commit }), "https://api.osv.dev/v1/query"]);
  try {
    return orWell(`whisper.cpp ${version}`, ofOsv(`whisper.cpp ${version}`, where, JSON.parse(answer) as OfOsv));
  } catch {
    throw new Error(`osv.dev knows nothing: ${short(lastWords(text))}`);
  }
}

function* packages(): Generator<Look> {
  yield* orWell("crates", ofCargo(audited("cargo")));
  for (const folder of ["web", "site"]) yield* orWell(`packages of ${folder}`, ofPnpm(folder, audited("pnpm", join(ROOT, folder))));
  yield* whisper();
}

// The helper for the way from outside

/** What `govulncheck` says in words. Only what our code really calls ends it with a number. */
export function ofGo(text: string): Look[] {
  const [called = ""] = text.split("\nYour code is affected by");
  return called.split(/^Vulnerability #\d+: /m).slice(1).map((one) => {
    const [, id = "", title = ""] = /^(\S+)\n([\s\S]*?)\n *More info:/.exec(one) ?? [];
    const found = /Found in: (\S+)@(\S+)/.exec(one);
    const well = /Fixed in: \S+@(\S+)/.exec(one)?.[1];
    return {
      what: found ? `${found[1]} ${found[2]}` : id,
      where: "helpers/tunnel/go.mod",
      why: `${short(title)} (${id}${well ? `, well since ${well}` : ""})`,
      log: one,
    };
  });
}

/** The tests of Go that are red, each with what it has said. "race detected" says that two have written at the same place at once. */
export function whyOfGo(text: string): { name: string; why: string }[] {
  return [...text.matchAll(/^--- FAIL: (\S+).*\n((?: {4}.*\n?)*)/gm)].map(([, name = "", said = ""]) => ({ name, why: short(said) }));
}

function* tunnel(): Generator<Look> {
  const folder = join(ROOT, "helpers/tunnel");
  const go = `go ${/go(\d\S*)/.exec(ask("go", ["version"], { folder }).text)?.[1]}`;
  const known = ask("govulncheck", ["./..."], { folder });
  const looks = ofGo(known.text);
  if (looks.length === 0 && !known.isWell) throw new Error(`govulncheck knows nothing: ${short(lastWords(known.text))}`);
  yield* orWell("packages of helpers/tunnel", looks);
  const { text, isWell } = ask("go", ["test", "-race", "./..."], { folder, patience: 25 });
  const red = whyOfGo(text).map(({ name, why }) => ({ what: go, where: `helpers/tunnel, ${name}`, why, log: text }));
  const all = { what: go, where: "helpers/tunnel, go test -race", why: isWell ? undefined : short(lastWords(text)), log: text };
  yield* red.length > 0 ? red : [all];
}

// What is told

const isRed = ({ why, isOnlySaid }: Look) => why !== undefined && !isOnlySaid;

/** One line for each, and those that are red come first. */
export function lines(looks: readonly Look[]): string[] {
  const mark = (look: Look) => (isRed(look) ? "RED " : look.why ? "said" : "well");
  const line = (look: Look) => `${mark(look)}  ${look.what}  ${look.where}${look.why ? `: ${look.why}` : ""}`;
  const said = looks.filter((look) => look.why && !isRed(look));
  return [...looks.filter(isRed), ...said, ...looks.filter((look) => !look.why)].map(line);
}

/** GitHub puts these over the page of a run, and into the first lines of it. */
export function forGitHub(looks: readonly Look[]): string[] {
  const plain = (text: string) => text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
  const inTitle = (text: string) => plain(text).replaceAll(":", "%3A").replaceAll(",", "%2C");
  return looks
    .filter(({ why }) => why)
    .map((look) => `::${isRed(look) ? "error" : "notice"} title=${inTitle(`${look.what}, ${look.where}`)}::${plain(look.why!)}`);
}

const WHAT: Record<string, () => Generator<Look>> = { programs, packages, tunnel };

function run(what: string): boolean {
  const looks: Look[] = [];
  try {
    for (const look of WHAT[what]!()) {
      looks.push(look);
      // Some of them take minutes, and somebody may be watching.
      console.log(lines([look])[0]);
    }
  } catch (problem) {
    looks.push({ what, where: "nothing more could be looked at", why: short((problem as Error).message) });
  }
  const isOnGitHub = process.env.GITHUB_ACTIONS === "true";
  if (isOnGitHub) console.log(forGitHub(looks).join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\`\`\`\n${lines(looks).join("\n")}\n\`\`\`\n`);
  for (const { what, where, log } of looks.filter((look) => isRed(look) && look.log)) {
    console.log(isOnGitHub ? `::group::${what}, ${where}\n${log}\n::endgroup::` : `\n${what}, ${where}\n${log}`);
  }
  console.log(`\n${lines(looks).join("\n")}`);
  return !looks.some(isRed);
}

if (import.meta.main) {
  const what = process.argv[2] ?? "";
  if (!(what in WHAT)) {
    console.log(`node scripts/weekly.ts ${Object.keys(WHAT).join(" | ")}`);
    process.exitCode = 2;
  } else {
    process.exitCode = run(what) ? 0 : 1;
  }
}
