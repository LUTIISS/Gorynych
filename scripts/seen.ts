import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Does the landing page show the app as it is now? Its windows are taken down from the page of the app (`pnpm scenes` in site), and nothing else
 * notices when they have grown old. So whoever takes them down also writes beside them what they were taken from, and here that is compared.
 * Before every release, after the last change of the page: `node scripts/seen.ts` (docs/how-to/seen.md).
 */

const ROOT = join(import.meta.dirname, "..");
/** Everything that the windows of the landing are drawn from. */
const PAGE = ["web/src", "web/public", "web/index.html", "web/tests/mock"];
/** One mark for the film and one for the rooms after it. */
const MARKS = ["site/scenes/frozen/taken-from.txt", "site/scenes/frozen/rooms/taken-from.txt"];
/** Where a change can be seen or felt, for the list below. */
const FELT = ["web/src", "apps", "crates", "helpers"];

const isDrawn = (path: string) => !/\.test\.tsx?$|\.DS_Store$/.test(path);

function fingerprint(): string {
  const all = createHash("sha256");
  const paths = PAGE.flatMap((path) => {
    if (!existsSync(join(ROOT, path))) return [];
    if (/\.\w+$/.test(path)) return [path];
    const inside = readdirSync(join(ROOT, path), { recursive: true, withFileTypes: true }).filter((one) => one.isFile());
    return inside.map((one) => join(one.parentPath, one.name).slice(ROOT.length + 1));
  });
  for (const path of paths.filter(isDrawn).sort()) all.update(path).update("\0").update(readFileSync(join(ROOT, path))).update("\0");
  return all.digest("hex");
}

/** For the scripts that take the windows down, once all of them are written. */
export const markAsTaken = (of: "film" | "rooms") => writeFileSync(join(ROOT, MARKS[of === "film" ? 0 : 1]!), `${fingerprint()}\n`);

if (import.meta.main) {
  const git = (...words: string[]) => execFileSync("git", words, { cwd: ROOT, encoding: "utf8" }).trim();
  const version = git("log", "-1", "--grep=^Version [0-9]", "--format=%h %s");
  const since = git("log", "--reverse", "--format=%s", `${version.split(" ")[0]}..HEAD`, "--", ...FELT).split("\n").filter(Boolean);
  console.log(`Since "${version.slice(version.indexOf(" ") + 1)}", for the notes, the README and the landing page:`);
  for (const one of since) console.log(`  ${one}`);
  const now = fingerprint();
  const old = MARKS.filter((mark) => !existsSync(join(ROOT, mark)) || readFileSync(join(ROOT, mark), "utf8").trim() !== now);
  if (old.length > 0) {
    console.error("\nThe windows on the landing page were taken down from another page of the app. In web: `pnpm exec vite build`, then in site: `pnpm scenes`.");
    process.exit(1);
  }
  console.log("\nThe windows on the landing page show the app as it is now.");
}
