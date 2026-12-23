import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const BUILT = "FUGUE_BUILT";

export interface Built {
  fugue: string;
  standIn: string;
}

/** Runs once before all tests. */
export default function build() {
  const said = execFileSync("cargo", ["build", "-p", "fugue", "-p", "fugue-stand-in", "--message-format=json"], {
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
  process.env[BUILT] = JSON.stringify({ fugue: programs.get("fugue")!, standIn: programs.get("stand-in")! } satisfies Built);
}
