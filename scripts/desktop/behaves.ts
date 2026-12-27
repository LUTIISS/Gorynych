// How the app behaves on a real desktop of macOS, where no test of its parts can look: its window in the full screen, the companion on a Dock that hides
// itself, and the way back after a crash. behaves.sh has built what this needs and has opened the app, on a Mac of GitHub that is thrown away.
//
// node behaves.ts FOLDER, with HAND and GORYNYCH as for stage.ts. It ends with 1 when anything is not as it should be, and says what.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ask, connect, him, NECK, order, out, picture, say, seconds, wait } from "./desk.ts";

const wrong: string[] = [];
const check = (is: boolean, what: string) => {
  say(`${is ? "ok   " : "WRONG"} ${what}`);
  if (!is) wrong.push(what);
};
/** Looks until it is so. */
async function becomes(what: string, is: () => Promise<boolean> | boolean, patience = 6): Promise<boolean> {
  const until = seconds() + patience;
  while (!(await is())) {
    if (seconds() > until) {
      check(false, what);
      return false;
    }
    await wait(0.1);
  }
  check(true, what);
  return true;
}

const windows = async () => (await order("windows")).windows ?? [];
const main = async () => (await windows()).find(({ of, layer, width }) => of === "Gorynych" && layer === 0 && width > 380);
/** Where a program fills the screen the Dock is not there, and neither is it on a desk that was left behind empty. */
const isOnTheDesktop = async () => (await windows()).some(({ of, layer }) => of === "Dock" && layer === 20);
const pid = () => {
  const { stdout } = spawnSync("pgrep", ["-x", "Gorynych"], { encoding: "utf8" });
  return Number(stdout.split("\n")[0]) || undefined;
};
const [display] = ((await order("displays")) as { displays: { width: number; height: number }[] }).displays;
const { width: wide, height: high } = display!;
say(`the display is ${wide} by ${high}`);

try {
  await connect();
  await ask("PATCH", "/api/settings", { companion: "gorynych", companionOut: true, companionOffered: true, companionStays: true, meeting: "done", updates: false });
  await becomes("the app has a window", async () => (await main()) !== undefined, 20);
  const before = (await main())!;

  // Whoever closes a window that fills the screen is back on the desktop, and it opens in its usual size the next time.
  await order("front", { app: "Gorynych" });
  say(`the green button: ${JSON.stringify(await order("fill", { app: "Gorynych" }))}`);
  await becomes("the window fills the screen", async () => !(await isOnTheDesktop()) && (await main())?.width === wide, 8);
  await wait(1);
  picture("1-full");
  await order("close", { app: "Gorynych" });
  await becomes("closed in the full screen it leads back to the desktop", isOnTheDesktop, 5);
  picture("2-closed");
  // macOS takes the window out of its full screen first, and for a moment it is still there.
  await becomes("and is gone from there", async () => (await main()) === undefined, 3);
  execFileSync("open", ["-a", "Gorynych"]);
  await becomes("opened again it has its size from before", async () => Math.abs(((await main())?.width ?? 0) - before.width) < 2, 6);

  // He stands at the lower edge, and a Dock comes out in front of him.
  execFileSync("defaults", ["write", "com.apple.dock", "autohide", "-bool", "true"]);
  execFileSync("killall", ["Dock"]);
  await order("move", { x: wide / 2, y: high / 2, for: 0.3 });
  await wait(4);
  await becomes("the companion is out", async () => (await him()) !== undefined, 15);
  const at = (await him())!;
  await order("move", { x: at.x + NECK.x, y: at.y + NECK.y, for: 0.4 });
  await order("down");
  await order("move", { x: wide / 2 + 40, y: high - 20, for: 0.6 });
  await order("up");
  await order("move", { x: wide / 2, y: high / 2, for: 0.3 });
  // So often he looks whether anything has changed around him.
  await wait(6);
  const stands = (await him())!;
  check(stands.y + stands.height > high - 30, `he stands at the lower edge (${JSON.stringify(stands)})`);
  picture("3-at-the-edge");
  await order("move", { x: wide / 2 - 120, y: high - 1, for: 0.3 });
  for (let n = 0; n < 12; n++) {
    await order("move", { x: wide / 2 - 120 + (n % 2), y: high - 1, for: 0.04 });
    say(`   the Dock comes: ${(await him())?.y}`);
  }
  await becomes("the Dock has lifted him", async () => stands.y - ((await him())?.y ?? stands.y) > 30, 3);
  picture("4-on-the-dock");
  await order("move", { x: wide / 2, y: high / 2, for: 0.3 });
  await becomes("and has let him down again", async () => Math.abs(((await him())?.y ?? 0) - stands.y) < 2, 4);

  // The network at home (apps/server/src/near.rs). This Mac plays the phone as well: with the root it believes the door, and without it nobody does.
  type Near = { near: string; address?: string; steps?: string; problem?: string };
  let near: Near = await ask<Near>("POST", "/api/near", { on: true });
  const curl = (...words: string[]) => spawnSync("curl", ["-sS", "-m", "20", ...words], { encoding: "utf8" });
  if (await becomes("the door to the network at home is open", async () => (near = await ask<Near>("GET", "/api/near")).near === "open", 25)) {
    const root = join(homedir(), "Library/Application Support/Gorynych/near/root.pem");
    const hello = `${near.address}/api/hello`;
    const believes = curl("--cacert", root, hello);
    check(believes.stdout.includes("link_or_face"), `whoever believes this Mac is asked for a link or a face (${believes.stdout}${believes.stderr})`);
    const doubts = curl(hello);
    check(doubts.status === 60, `whoever does not believe it does not get in (${doubts.status} ${doubts.stderr.trim()})`);
    const steps = curl("-A", "iPhone", `${near.steps}/`);
    check(steps.stdout.includes("Certificate Trust Settings"), `without a seal there are the three steps (${steps.stdout.length} letters ${steps.stderr})`);
    const profile = curl(`${near.steps}/Gorynych.mobileconfig`);
    writeFileSync(join(out, "Gorynych.mobileconfig"), profile.stdout);
    check(spawnSync("plutil", ["-lint", join(out, "Gorynych.mobileconfig")]).status === 0, "the profile is one that macOS can read");
    await ask("POST", "/api/near", { on: false });
    await becomes("and closed nobody answers there", () => curl("--cacert", root, hello).status === 7, 10);
  } else say(JSON.stringify(near));

  // It falls, and is back without anybody at the Mac, behind whatever is in front.
  await order("close", { app: "Gorynych" });
  await wait(6);
  execFileSync("open", ["-a", "TextEdit"]);
  await wait(2);
  const first = pid();
  execFileSync("kill", ["-ABRT", String(first)]);
  if (await becomes("after a crash it is back by itself", () => pid() !== undefined && pid() !== first, 15)) {
    await connect();
    check((await main()) === undefined, "its window was closed, and stays so");
    const { stdout } = spawnSync("osascript", ["-e", 'tell application "System Events" to name of first process whose frontmost is true'], { encoding: "utf8" });
    check(!stdout.includes("Gorynych"), `it takes the front from nobody (${stdout.trim()})`);
    type Told = { fall?: { kind: string; version: string; trace?: string } };
    const trace = async () => (await ask<Told>("GET", "/api/state")).fall?.trace ?? "";
    await becomes("and it knows what macOS has written down of it", async () => /SIGABRT|fell in/.test(await trace()), 170);
    const reports = join(homedir(), "Library/Logs/DiagnosticReports");
    say(`macOS has written: ${existsSync(reports) ? readdirSync(reports).join(", ") : "nothing"}`);
    say(JSON.stringify((await ask<Told>("GET", "/api/state")).fall)?.slice(0, 900) ?? "no fall");
  }
  // Whoever ends it wants it gone.
  const second = pid();
  spawnSync("osascript", ["-e", 'quit app "Gorynych"']);
  await becomes("closed by somebody it goes", () => pid() === undefined, 20);
  await wait(4);
  check(pid() === undefined, `and stays closed (it was ${second})`);
} catch (problem) {
  check(false, `it broke: ${problem instanceof Error ? problem.stack : String(problem)}`);
  picture("9-broken");
}
say(wrong.length > 0 ? `NOT as it should be:\n${wrong.join("\n")}` : "All as it should be.");
process.exit(wrong.length > 0 ? 1 : 0);
