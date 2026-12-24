import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FolderList } from "@/api/types";
import { type Cursor, columnsCursor, listCursor, treeCursor } from "./cursor";
import { createWalk } from "./walk";

const home = "/Users/me";
const inside: Record<string, string[]> = {
  [home]: ["Closed", "Empty", "Projects"],
  [`${home}/Empty`]: [],
  [`${home}/Projects`]: ["site", "video"],
  [`${home}/Projects/site`]: ["src"],
};

/** A Mac that answers at once, and a list of what it was asked. */
async function atHome() {
  const asked: string[] = [];
  const read = async (path = home): Promise<FolderList> => {
    asked.push(path);
    const names = inside[path];
    if (!names) throw new Error("Нельзя");
    return { path, home, folders: names.map((name) => ({ name, path: `${path}/${name}`, git: false })) };
  };
  const walk = createWalk({ read, reason: (error) => (error as Error).message });
  await walk.start();
  asked.length = 0;
  return { walk, asked, place: () => walk.state.get().place?.slice(home.length + 1) };
}

/** Presses a key and lets everything that follows from it happen. */
const press = async (cursor: Cursor, key: "into" | "out" | "up") => {
  cursor[key]();
  await vi.advanceTimersByTimeAsync(1000);
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("the keyboard in the columns", () => {
  it("begins with nothing, goes in to the first folder and out to the one around", async () => {
    const { walk, place } = await atHome();
    const moved = vi.fn();
    const cursor = () => columnsCursor(walk, moved);
    expect(cursor()).toMatchObject({ at: -1, rows: [{ name: "Closed" }, { name: "Empty" }, { name: "Projects" }] });
    cursor().to(`${home}/Projects`);
    expect(cursor().at).toBe(2);
    await press(cursor(), "into");
    expect(place()).toBe("Projects/site");
    expect(moved).toHaveBeenCalledOnce();
    expect(cursor().rows.map(({ name }) => name)).toEqual(["site", "video"]);
    await press(cursor(), "out");
    expect(place()).toBe("Projects");
    // There is nothing at the left of the first column, but always something above.
    await press(cursor(), "out");
    expect(place()).toBe("Projects");
    await press(cursor(), "up");
    expect(walk.state.get().place).toBe(home);
    await press(cursor(), "up");
    expect(walk.state.get().place).toBe(home);
  });

  it("looks into a folder only when it is stood on for a while, and at once when it is gone into", async () => {
    const { walk, asked, place } = await atHome();
    columnsCursor(walk, () => {}).to(`${home}/Closed`);
    await vi.advanceTimersByTimeAsync(100);
    columnsCursor(walk, () => {}).to(`${home}/Projects`);
    expect(asked).toEqual([]);
    await press(columnsCursor(walk, () => {}), "into");
    expect(asked[0]).toBe(`${home}/Projects`);
    expect(asked).not.toContain(`${home}/Closed`);
    expect(place()).toBe("Projects/site");
  });

  it("stays before a folder that is empty or closed", async () => {
    const { walk, place } = await atHome();
    for (const name of ["Empty", "Closed"]) {
      columnsCursor(walk, () => {}).to(`${home}/${name}`);
      await press(columnsCursor(walk, () => {}), "into");
      expect(place()).toBe(name);
    }
  });
});

describe("the keyboard in the tree", () => {
  it("unfolds first and goes in then, folds first and goes out then", async () => {
    const { walk, place } = await atHome();
    treeCursor(walk).to(`${home}/Projects`);
    const seen = async (key: "into" | "out" | "up") => {
      await press(treeCursor(walk), key);
      return [place(), treeCursor(walk).rows.length];
    };
    expect(await seen("into")).toEqual(["Projects", 5]);
    expect(await seen("into")).toEqual(["Projects/site", 5]);
    expect(await seen("into")).toEqual(["Projects/site", 6]);
    expect(await seen("out")).toEqual(["Projects/site", 5]);
    expect(await seen("out")).toEqual(["Projects", 5]);
    expect(await seen("out")).toEqual(["Projects", 3]);
    expect(await seen("out")).toEqual(["Projects", 3]);
    await press(treeCursor(walk), "up");
    expect(walk.state.get().place).toBe(home);
  });

  it("asks once more for a folder that was closed", async () => {
    const { walk, asked } = await atHome();
    treeCursor(walk).to(`${home}/Closed`);
    await press(treeCursor(walk), "into");
    await press(treeCursor(walk), "into");
    expect(asked).toEqual([`${home}/Closed`, `${home}/Closed`]);
  });

  it("does nothing at a folder without others inside", async () => {
    const { walk, place } = await atHome();
    treeCursor(walk).to(`${home}/Empty`);
    await press(treeCursor(walk), "into");
    await press(treeCursor(walk), "into");
    expect(place()).toBe("Empty");
  });
});

describe("the keyboard in the list", () => {
  it("goes in to the first folder, and back onto the row it has come from", async () => {
    const { walk, place } = await atHome();
    let pointed: string | undefined;
    const cursor = () =>
      listCursor(walk, {
        pointed,
        point: (path) => {
          pointed = path;
        },
        go: (path) => walk.go(path),
        goUp: () => walk.go(home),
        moved: () => {},
      });
    expect(cursor().at).toBe(-1);
    // Nothing is pointed at, so there is nothing to go into.
    await press(cursor(), "into");
    expect(walk.state.get().place).toBe(home);
    cursor().to(`${home}/Projects`);
    await press(cursor(), "into");
    expect([place(), pointed]).toEqual(["Projects", `${home}/Projects/site`]);
    await press(cursor(), "out");
    expect([walk.state.get().place, pointed]).toEqual([home, `${home}/Projects`]);
    // One that does not open leaves everything as it was.
    cursor().to(`${home}/Closed`);
    await press(cursor(), "into");
    expect([walk.state.get().place, pointed]).toEqual([home, `${home}/Closed`]);
  });
});
