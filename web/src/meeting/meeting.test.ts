import { describe, expect, it } from "vitest";
import type { Account, Session } from "@/api/types";
import { foldersToBegin, placeOf } from "./folders";
import { programsOf, teamOf } from "./programs";

const account = (id: string, status: Account["status"]): Account => {
  const [provider, name] = id.split("/") as [Account["provider"], string];
  return { id, rev: 1, provider, name, own: name === "own", status, limits: [], models: [] };
};
const talk = (folder: string, at: string): Session => ({ provider: "claude", accountId: "claude/own", id: folder + at, title: "", folder, at });

describe("who is there", () => {
  it("each program is there once, with the login that has got furthest", () => {
    const accounts = [account("claude/own", "signed_out"), account("claude/work", "ready"), account("codex/own", "checking")];
    expect(programsOf(accounts).map(({ provider, status, account }) => [provider, status, account?.id])).toEqual([
      ["claude", "ready", "claude/work"],
      ["codex", "checking", "codex/own"],
      ["antigravity", "not_installed", undefined],
    ]);
  });

  it("those who can answer make the team, one of each program and nobody else", () => {
    const accounts = [account("claude/own", "ready"), account("claude/work", "ready"), account("codex/own", "problem"), account("antigravity/own", "ready")];
    expect(teamOf(accounts).map(({ id }) => id)).toEqual(["claude/own", "antigravity/own"]);
    expect(teamOf([account("claude/own", "checking")])).toEqual([]);
  });
});

describe("where one could begin", () => {
  it("offers where the person has worked in a terminal, the latest first and each folder once", () => {
    const talks = [
      talk("/Users/me/Projects/shop", "2026-12-20T10:00:00Z"),
      talk("/Users/me/Projects/blog/", "2026-12-24T10:00:00Z"),
      talk("/Users/me/Projects/shop", "2026-12-23T10:00:00Z"),
      talk("/Volumes/Drive/video", "2026-12-22T10:00:00Z"),
      talk("/Users/me/Projects/old", "2026-01-01T10:00:00Z"),
      talk("/Users/me/Projects/older", "2025-01-01T10:00:00Z"),
    ];
    expect(foldersToBegin(talks)).toEqual(["/Users/me/Projects/blog", "/Users/me/Projects/shop", "/Volumes/Drive/video", "/Users/me/Projects/old"]);
  });

  it("offers nothing that is no project, and nothing that macOS would ask about", () => {
    const places = ["/", "/Users/me", "/Users/me/", "/Users/me/Desktop", "/Users/me/Documents", "/Users/me/Downloads", "/Users/me/Library/Caches/x", "/Users/me/.claude", "/private/tmp/try", "/tmp", "/Volumes/Drive", "/Users/me/shop/.git/x"];
    expect(foldersToBegin(places.map((place) => talk(place, "2026-12-24T10:00:00Z")))).toEqual([]);
    expect(foldersToBegin([talk("/Users/me/Documents/site", "2026-12-24T10:00:00Z")])).toEqual(["/Users/me/Documents/site"]);
  });

  it("says where a folder lies as people write it", () => {
    expect(["/Users/me/Projects/shop", "/Users/me/shop", "/Volumes/Drive/video", "/shop"].map(placeOf)).toEqual(["~/Projects", "~", "/Volumes/Drive", "/"]);
  });
});
