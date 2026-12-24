import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type AtWork, Figure, type Pose } from "./figure";
import { companions } from "./mood";

const poses: Pose[] = ["rests", "walks", "sits", "works", "needed", "done", "spent", "sleeps"];
const drawn = (who: (typeof companions)[number], pose: Pose, atWork: AtWork = {}, busy = false) =>
  renderToStaticMarkup(createElement(Figure, { who, pose, atWork, busy }));

describe("the figures", () => {
  it.each(companions)("%s has every outline of every state, and another picture for each", (who) => {
    const all = poses.map((pose) => drawn(who, pose, { claude: pose === "needed" ? "waits" : "writes" }));
    for (const svg of all) {
      expect(svg.match(/<path /g)!.length).toBe(svg.match(/<path [^>]*\bd="M/g)!.length);
      expect(svg.match(/<path /g)!.length).toBeGreaterThan(4);
    }
    // Walking and standing differ only in what moves.
    expect(new Set(all).size).toBe(poses.length);
  });

  it("nobody moves while no words come, though there is work", () => {
    for (const who of companions) {
      expect(drawn(who, "works", { codex: "writes" }, true)).toMatch(/animate-(forge|strike|drift|sway)/);
      expect(drawn(who, "works", { codex: "writes" }, false)).not.toContain("animate-");
    }
    // And no spark flies from a hammer that hangs in the air.
    const outlines = (busy: boolean) => drawn("ilya", "works", {}, busy).match(/<path /g)!.length;
    expect(outlines(true) - outlines(false)).toBe(5);
  });

  it("the head that brings the letter is the one that needs the person", () => {
    const at = (atWork: AtWork) => /translate\(([-\d.]+) [-\d.]+\)"><g class="animate-hand-over/.exec(drawn("gorynych", "needed", atWork))![1];
    expect(Number(at({ claude: "waits", codex: "writes" }))).toBeLessThan(10);
    expect(Number(at({ codex: "waits", claude: "writes" }))).toBeGreaterThan(40);
  });
});
