import { describe, expect, it } from "vitest";
import type { FolderItem } from "@/api/types";
import { inSight, type Row, rowsOf, seenOf, step, wayTo } from "./rows";

const folder = (name: string): FolderItem => ({ name, kind: "folder" });
const file = (name: string): FolderItem => ({ name, kind: "code" });

const folders = {
  "": { items: [folder("docs"), folder("src"), file("app.ts")] },
  src: { items: [folder("parts"), file("index.ts")], more: 40 },
  "src/parts": { items: [file("a.ts")] },
};
const rows = (...open: string[]) => rowsOf(folders, new Set(open));
const ways = (all: Row[]) => all.map(({ way, depth }) => `${depth} ${way}`);

describe("the tree of a folder", () => {
  it("shows what is open, each folder with what lies in it", () => {
    expect(ways(rows())).toEqual(["0 docs", "0 src", "0 app.ts"]);
    expect(ways(rows("src", "src/parts"))).toEqual(["0 docs", "0 src", "1 src/parts", "2 src/parts/a.ts", "1 src/index.ts", "1 src/…", "0 app.ts"]);
    expect(rows("src").find(({ more }) => more)).toMatchObject({ more: 40 });
    // One that lies in a folder that is closed stays out of sight, and one that is only just opened is empty.
    expect(ways(rows("src/parts", "docs"))).toEqual(["0 docs", "0 src", "0 app.ts"]);
    expect(rows("src")[1]).toMatchObject({ isOpen: true, place: 2, among: 3 });
  });

  it("is walked through with the keys as in every tree", () => {
    const all = rows("src", "src/parts");
    const from = (way: string | undefined, key: string) => step(all, way, key)?.way;
    expect([from(undefined, "ArrowDown"), from(undefined, "ArrowUp")]).toEqual(["docs", "app.ts"]);
    expect([from("src", "ArrowDown"), from("src", "ArrowUp"), from("app.ts", "ArrowDown")]).toEqual(["src/parts", "docs", "app.ts"]);
    expect([from("src", "ArrowRight"), from("docs", "ArrowRight")]).toEqual(["src/parts", "docs"]);
    expect([from("src/parts/a.ts", "ArrowLeft"), from("docs", "ArrowLeft")]).toEqual(["src/parts", undefined]);
    expect([from("src", "Home"), from("src", "End")]).toEqual(["docs", "app.ts"]);
    // A letter leads to the next name that begins with it, around the end as well.
    expect([from("docs", "a"), from("src/parts/a.ts", "A"), from("app.ts", "a"), from("docs", "x")]).toEqual(["src/parts/a.ts", "app.ts", "src/parts/a.ts", undefined]);
  });

  it("draws only the lines that are near", () => {
    expect(inSight(50_000, 32, 0, 640)).toEqual([0, 32]);
    expect(inSight(50_000, 32, 32_000, 640)).toEqual([988, 1032]);
    expect(inSight(5, 32, 0, 640)).toEqual([0, 5]);
    expect(inSight(0, 32, 0, 640)).toEqual([0, 0]);
  });

  it("asks only for folders that can be seen, however many were opened before", () => {
    expect(seenOf(new Set(["src", "src/parts", "docs/old/deep", "docs/old"]))).toEqual(["src", "src/parts"]);
    expect(seenOf(new Set())).toEqual([]);
  });

  it("knows the folders on the way to a file", () => {
    expect(wayTo("src/parts/a.ts")).toEqual(["src", "src/parts"]);
    expect(wayTo("a.ts")).toEqual([]);
  });
});
