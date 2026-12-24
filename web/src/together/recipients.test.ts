import { describe, expect, it } from "vitest";
import { afterSending, everybody, isChosen, type Recipients, toggle } from "./recipients";

const members = ["claude", "codex", "antigravity"];
const chosen = (now: Recipients, checker?: string) => members.filter((id) => isChosen(now, id, checker));

describe("who gets the next message", () => {
  it("is everybody, and a choice holds for the messages that follow", () => {
    expect(chosen(everybody)).toEqual(members);
    const without = toggle(everybody, "codex", members);
    expect(chosen(afterSending(without))).toEqual(["claude", "antigravity"]);
    expect(chosen(toggle(without, "codex", members))).toEqual(members);
  });

  it("is not the one who checks, unless the person presses on it, and then only this once", () => {
    expect(chosen(everybody, "codex")).toEqual(["claude", "antigravity"]);
    const asked = toggle(everybody, "codex", members, "codex");
    expect(chosen(asked, "codex")).toEqual(members);
    // Only the one who checks is asked now.
    const alone = toggle(toggle(asked, "claude", members, "codex"), "antigravity", members, "codex");
    expect(chosen(alone, "codex")).toEqual(["codex"]);
    expect(chosen(afterSending(alone), "codex")).toEqual(["claude", "antigravity"]);
  });

  it("changes with the check itself, and the choice about the others stays", () => {
    const without = toggle(everybody, "antigravity", members);
    expect(chosen(without, "codex")).toEqual(["claude"]);
    expect(chosen(without, undefined)).toEqual(["claude", "codex"]);
    // Somebody who was left out before and checks now is still no recipient.
    expect(chosen(without, "antigravity")).toEqual(["claude", "codex"]);
  });
});
