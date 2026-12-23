import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const BUILT = "SHTAB_BUILT";

export interface Built {
  shtab: string;
  standIn: string;
}

/** Runs once before all tests. */
export default function build() {
  const said = execFileSync("cargo", ["build", "-p", "shtab", "-p", "shtab-stand-in", "--message-format=json"], {
    cwd: fileURLToPath(new URL("../../..", import.meta.url)),
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "inherit"],
  });
  const programs = new Map<string, string>();
  for (const line of said.split("\n")) {
    if (!line.startsWith("{")) continue;
    const { executable, target } = JSON.parse(line) as { executable?: string; target?: { name: string } };
    if (executable && target) programs.set(target.name, executable);
  }
  process.env[BUILT] = JSON.stringify({ shtab: programs.get("shtab")!, standIn: programs.get("stand-in")! } satisfies Built);
}
