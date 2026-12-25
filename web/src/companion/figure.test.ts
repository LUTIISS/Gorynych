import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type AtWork, Figure } from "./figure";
import { heroes } from "./heroes";
import type { Pose } from "./kit";
import { companions } from "./mood";

const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
const poses: Pose[] = ["rests", "walks", "sits", "works", "needed", "done", "spent", "sleeps"];
const drawn = (who: (typeof companions)[number], pose: Pose, atWork: AtWork = {}, busy = false) =>
  renderToStaticMarkup(createElement(Figure, { who, pose, atWork, busy }));

describe("the companions", () => {
  it.each(companions)("%s has every outline of every state, and another picture for each", (who) => {
    // Without the <svg> around it, which names the pose.
    const all = poses.map((pose) => drawn(who, pose, { claude: pose === "needed" ? "waits" : "writes" }).replace(/^<svg [^>]*>/, ""));
    for (const svg of all) {
      expect(svg.match(/<path /g)!.length).toBe(svg.match(/<path [^>]*\bd="M/g)!.length);
      expect(svg.match(/<path /g)!.length).toBeGreaterThan(4);
      expect(svg).not.toMatch(/NaN|undefined/);
    }
    // Walking and standing differ only in what moves.
    expect(new Set(all).size).toBe(poses.length);
  });

  it("are made of colours that are there by day and by night", () => {
    const inks = Object.values(heroes).flatMap((hero) => poses.flatMap((pose) => hero[pose]().map(({ ink }) => ink)));
    for (const ink of new Set(inks)) expect(css, ink).toMatch(new RegExp(`--ink-${ink}: (light-dark\\(#[0-9a-f]{6}, #[0-9a-f]{6}\\)|var\\(--[a-z-]+\\));`));
  });

  it("nobody moves while no words come, though there is work, and everybody walks on two feet or hops", () => {
    for (const who of companions) {
      expect(drawn(who, "works", { codex: "writes" }, true)).toMatch(/animate-(forge|strike|drift|sway)/);
      expect(drawn(who, "works", { codex: "writes" }, false)).not.toContain("animate-");
      expect(drawn(who, "rests")).not.toContain("animate-");
      expect(drawn(who, "walks")).toMatch(/animate-stride.*animate-stride|animate-hop/s);
    }
    // And no spark flies from a hammer that hangs in the air.
    const outlines = (busy: boolean) => drawn("ilya", "works", {}, busy).match(/<path /g)!.length;
    expect(outlines(true) - outlines(false)).toBe(5);
  });

  it("whoever is needed brings a letter, and of Gorynych it is the head that needs the person", () => {
    for (const who of companions) expect(drawn(who, "needed", { claude: "waits" }).match(/animate-hand-over/g)?.length ?? 0).toBeGreaterThan(0);
    const at = (atWork: AtWork) => /translate\(([-\d.]+) [-\d.]+\)"><g class="animate-hand-over/.exec(drawn("gorynych", "needed", atWork))![1];
    expect(Number(at({ claude: "waits", codex: "writes" }))).toBeLessThan(10);
    expect(Number(at({ codex: "waits", claude: "writes" }))).toBeGreaterThan(40);
  });
});
