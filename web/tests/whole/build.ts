import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const BUILT = "GORYNYCH_BUILT";

export interface Built {
  gorynych: string;
  standIn: string;
  /** Draws the files of a chat. Here it is the real one. */
  draw: string;
  /** And this one lays out those of Office. */
  lay: string;
  /** Of the pretended address outside. */
  certificate: string;
  key: string;
}

/** A browser under test does not ask who has signed it. */
function makeCertificate() {
  const folder = mkdtempSync(join(tmpdir(), "gorynych-certificate-"));
  const [certificate, key, words] = ["certificate.pem", "key.pem", "words"].map((name) => join(folder, name));
  const lines = ["[req]", "distinguished_name=who", "x509_extensions=more", "prompt=no", "[who]", "CN=localhost"];
  writeFileSync(words!, [...lines, "[more]", "subjectAltName=DNS:localhost", ""].join("\n"));
  const ask = ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-config", words!];
  execFileSync("openssl", [...ask, "-keyout", key!, "-out", certificate!], { stdio: "ignore" });
  return { certificate: certificate!, key: key! };
}

/** Runs once before all tests. */
export default function build() {
  const said = execFileSync("cargo", ["build", "-p", "gorynych", "-p", "gorynych-draw", "-p", "gorynych-stand-in", "--message-format=json"], {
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
  const [gorynych, standIn, draw, lay] = ["gorynych", "stand-in", "gorynych-draw", "gorynych-lay"].map((name) => programs.get(name)!);
  const built = { gorynych: gorynych!, standIn: standIn!, draw: draw!, lay: lay!, ...makeCertificate() };
  process.env[BUILT] = JSON.stringify(built satisfies Built);
}
