// An iPhone gets to know a Mac in its home network and comes in, in its own Safari and its own Settings (apps/server/src/near.rs, believe.rs). It is one of
// the simulator, whose Safari, whose trust and whose passkeys are those of iOS. What stands in the three steps has to be what a person finds there.
//
// node iphone.ts FOLDER, with HAND and GORYNYCH as for stage.ts. behaves.sh has opened the app, on a Mac of GitHub. The hand that holds the
// iPhone is ../iphone. Every picture of the way lies in FOLDER.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ask, connect, out, say, wait } from "./desk.ts";

const { GORYNYCH_LANGUAGE: language = "en" } = process.env;
const project = join(import.meta.dirname, "../iphone/Meets.xcodeproj");
const wrong: string[] = [];
const check = (is: boolean, what: string) => {
  say(`${is ? "ok   " : "WRONG"} ${what}`);
  if (!is) wrong.push(what);
};
const simctl = (...words: string[]) => execFileSync("xcrun", ["simctl", ...words], { encoding: "utf8", maxBuffer: 1 << 26 });

// The iPhone

interface Found {
  udid: string;
  name: string;
}
const { devices } = JSON.parse(simctl("list", "devices", "available", "-j")) as { devices: Record<string, Found[]> };
const [system, phones] = Object.entries(devices)
  .filter(([system, all]) => system.includes(".iOS-") && all.some(({ name }) => /^iPhone \d+ Pro$/.test(name)))
  .sort(([one], [other]) => other.localeCompare(one, "en", { numeric: true }))[0]!;
const { udid, name } = phones.find(({ name }) => /^iPhone \d+ Pro$/.test(name))!;
say(`${name}, ${system.split(".").at(-1)}`);
const boot = () => {
  spawnSync("xcrun", ["simctl", "boot", udid]);
  simctl("bootstatus", udid);
};
boot();
if (language !== "en") {
  simctl("spawn", udid, "defaults", "write", "-g", "AppleLanguages", "-array", language, "en");
  simctl("spawn", udid, "defaults", "write", "-g", "AppleLocale", "-string", "ru_RU");
  simctl("shutdown", udid);
  boot();
}
say("it is on");
// It knows a face from now on.
simctl("spawn", udid, "notifyutil", "-s", "com.apple.BiometricKit.enrollmentChanged", "1");
simctl("spawn", udid, "notifyutil", "-p", "com.apple.BiometricKit.enrollmentChanged");

const products = join(process.env.RUNNER_TEMP ?? out, "meets");
const hold = (what: string[], more: object = {}) => {
  const words = [...what, "-project", project, "-scheme", "Meets", "-destination", `id=${udid}`, "-derivedDataPath", products];
  return new Promise<boolean>((done) => {
    const held = spawn("xcodebuild", words, { env: { ...process.env, ...more }, stdio: ["ignore", "pipe", "pipe"] });
    for (const said of [held.stdout, held.stderr]) said.setEncoding("utf8").on("data", (piece: string) => process.stdout.write(piece));
    held.on("close", (code) => done(code === 0));
  });
};
/** One thing that the person does. */
async function does(what: string, test: string, more: Record<string, string> = {}): Promise<boolean> {
  const result = join(products, `${test}.xcresult`);
  const given = Object.fromEntries(Object.entries({ LANGUAGE: language, ...more }).map(([key, value]) => [`TEST_RUNNER_${key}`, value]));
  const is = await hold(["test-without-building", `-only-testing:Meets/Meets/${test}`, "-resultBundlePath", result], given);
  const pictures = join(products, `${test}-pictures`);
  mkdirSync(pictures, { recursive: true });
  spawnSync("xcrun", ["xcresulttool", "export", "attachments", "--path", result, "--output-path", pictures], { stdio: "inherit" });
  type Taken = { attachments: { exportedFileName: string; suggestedHumanReadableName: string }[] };
  for (const { attachments } of JSON.parse(readFileSync(join(pictures, "manifest.json"), "utf8")) as Taken[]) {
    for (const { exportedFileName, suggestedHumanReadableName } of attachments) {
      renameSync(join(pictures, exportedFileName), join(out, suggestedHumanReadableName.replace(/_\d+_[0-9A-F-]+(?=\.\w+$)/, "")));
    }
  }
  check(is, what);
  return is;
}

type Near = { near: string; address?: string; steps?: string; came?: string; problem?: string };
let showing: NodeJS.Timeout | undefined;
try {
  await connect();
  await ask("PATCH", "/api/settings", { meeting: "done", updates: false });
  let near = await ask<Near>("POST", "/api/near", { on: true });
  for (let n = 0; near.near !== "open" && n < 60; n++) {
    await wait(0.5);
    near = await ask<Near>("GET", "/api/near");
  }
  check(near.near === "open", `the door is open (${near.problem ?? near.near})`);
  if (!(await hold(["build-for-testing", "-quiet"]))) throw new Error("the hand was not built");
  say("the hand is ready");

  await does("it reads the three steps and takes the profile", "test1ReadsTheStepsAndTakesTheProfile", { STEPS: near.steps! });
  const isIn = await does("the profile is installed in Settings", "test2InstallsIt");
  const isTrusted = isIn && (await does("the trust is switched on", "test3SwitchesTheTrustOn"));
  if (!isTrusted) {
    // The rest can be looked at all the same.
    say("it gets the certificate from us, so that one sees how it goes on");
    simctl("keychain", udid, "add-root-cert", join(homedir(), "Library/Application Support/Gorynych/near/root.pem"));
  }
  await does("the page with the steps notices it by itself", "test4TheStepsSayThatItIsDone");

  const { url } = await ask<{ url: string }>("POST", "/api/devices/link?near=true");
  // Whoever is asked for the face shows it.
  showing = setInterval(() => spawnSync("xcrun", ["simctl", "spawn", udid, "notifyutil", "-p", "com.apple.BiometricKit_Sim.pearl.match"]), 1500);
  await does("it comes in with a link and a face", "test5ComesInWithALinkAndAFace", { LINK: url });
  const names = (await ask<{ name: string }[]>("GET", "/api/devices")).map(({ name }) => name);
  check(names.some((name) => name.includes("iPhone")), `the Mac knows it (${names.join(", ")})`);
  check((await ask<Near>("GET", "/api/near")).came !== undefined, "and that somebody has come in at home");
} catch (problem) {
  check(false, `it broke: ${problem instanceof Error ? problem.stack : String(problem)}`);
}
clearInterval(showing);
say(wrong.length > 0 ? `NOT as it should be:\n${wrong.join("\n")}` : "All as it should be.");
process.exit(wrong.length > 0 ? 1 : 0);
