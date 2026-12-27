// Makes CHANGELOG.md out of what the app shows after an update (web/src/fresh/versions.ts), so there is one text and not two.
//
//   node scripts/changelog.ts            writes it
//   node scripts/changelog.ts --check    says whether it is what it should be, and whether the version in Cargo.toml has an entry
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Version, versions } from "../web/src/fresh/versions.ts";

const ROOT = join(import.meta.dirname, "..");
const FILE = join(ROOT, "CHANGELOG.md");
const RELEASES = "https://github.com/LUTIISS/Gorynych/releases/tag";

const month = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function written({ version, day, pieces, also = [] }: Version): string {
  const head = day ? `## [${version}](${RELEASES}/v${version}), ${month.format(new Date(day))}` : `## ${version}, not released yet`;
  const large = pieces.map(({ title, text }) => `- **${title[1]}.** ${text[1]}`);
  return [head, "", ...large, ...also.map((words) => `- ${words[1]}`)].join("\n");
}

const all = [
  "# What every version has brought",
  "",
  "The app shows the same after an update, and keeps all of it in the settings under “What’s New”. The whole notes of a version, with everything that was",
  "mended, are at its release.",
  "",
  versions.map(written).join("\n\n"),
  "",
].join("\n");

if (process.argv.includes("--check")) {
  const now = /^version = "(.*)"/m.exec(readFileSync(join(ROOT, "Cargo.toml"), "utf8"))![1];
  const wrong = [
    versions.some(({ version }) => version === now) ? undefined : `The version ${now} of Cargo.toml has no entry in web/src/fresh/versions.ts.`,
    versions.slice(1).every(({ day }) => day) ? undefined : "Only the first version may be without its day.",
    readFileSync(FILE, "utf8") === all ? undefined : "CHANGELOG.md is not what the app says: node scripts/changelog.ts",
  ].filter(Boolean);
  if (wrong.length > 0) {
    console.error(wrong.join("\n"));
    process.exit(1);
  }
  console.log(`${versions.length} versions, and the app says the same as CHANGELOG.md.`);
} else {
  writeFileSync(FILE, all);
  console.log(`${versions.length} versions are written down.`);
}
