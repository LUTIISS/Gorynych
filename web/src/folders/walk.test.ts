import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FolderList } from "@/api/types";
import { createWalk } from "./walk";

const home = "/Users/me";
const tree: Record<string, string[]> = {
  [home]: ["Closed", "Music", "Projects"],
  [`${home}/Music`]: [],
  [`${home}/Projects`]: ["site", "video"],
  [`${home}/Projects/site`]: ["src"],
  [`${home}/Projects/site/src`]: [],
};

function list(path: string): FolderList {
  const inside = tree[path];
  if (!inside) throw new Error("Такой папки нет");
  return { path, home, folders: inside.map((name) => ({ name, path: `${path}/${name}`, git: false })) };
}

/** Answers come when the test lets them. */
function mac() {
  const asked: { path: string; answer(): void }[] = [];
  const read = (path?: string) =>
    new Promise<FolderList>((resolve, reject) => {
      const wanted = path?.replace(/^~/, home) ?? home;
      asked.push({
        path: wanted,
        answer() {
          try {
            resolve(list(wanted));
          } catch (error) {
            reject(error);
          }
        },
      });
    });
  const answer = async (path: string) => {
    const place = asked.findIndex((one) => one.path === path);
    if (place === -1) throw new Error(`nobody has asked for ${path}, only for ${asked.map((one) => one.path)}`);
    asked.splice(place, 1)[0]!.answer();
    await vi.advanceTimersByTimeAsync(0);
  };
  const walk = createWalk({ read, reason: (error) => (error as Error).message });
  return { walk, answer, asked: () => asked.map(({ path }) => path), now: () => walk.state.get() };
}

async function atHome() {
  const all = mac();
  void all.walk.start();
  await all.answer(home);
  return all;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("a walk through folders", () => {
  it("begins at home, and says why when it cannot", async () => {
    const { now } = await atHome();
    expect(now()).toMatchObject({ home, place: home });
    const broken = createWalk({ read: () => Promise.reject(new Error("Нет связи")), reason: (error) => (error as Error).message });
    await broken.start();
    expect(broken.state.get().failure).toBe("Нет связи");
  });

  it("goes to a written path with the whole way there, and the view changes only when all of it is known", async () => {
    const { walk, answer, asked, now } = await atHome();
    const arrived = walk.go("~/Projects/site", true);
    expect(now()).toMatchObject({ place: home, going: true });
    expect(now().ahead, "nobody knows yet what it is called there").toBeUndefined();
    await answer(`${home}/Projects/site`);
    expect(now().place).toBe(home);
    expect(asked()).toEqual([`${home}/Projects`]);
    await answer(`${home}/Projects`);
    expect(await arrived).toBe(true);
    expect(now()).toMatchObject({ place: `${home}/Projects/site`, going: false });
    expect([...now().unfolded]).toEqual([home, `${home}/Projects`, `${home}/Projects/site`]);
  });

  it("stays where it is when a path is not there", async () => {
    const { walk, answer, now } = await atHome();
    const arrived = walk.go("~/nowhere", true);
    await answer(`${home}/nowhere`);
    expect(await arrived).toBe(false);
    expect(now()).toMatchObject({
      place: home,
      going: false,
      refusal: { target: "~/nowhere", written: true, problem: "Такой папки нет" },
    });
    walk.stand(`${home}/Music`);
    expect(now().refusal).toBeUndefined();
  });

  it("is not led away by an answer that comes when the person has gone on", async () => {
    const { walk, answer, now } = await atHome();
    const first = walk.go(`${home}/Music`);
    const second = walk.go(`${home}/Projects`);
    await answer(`${home}/Projects`);
    expect(await second).toBe(true);
    await answer(`${home}/Music`);
    expect(await first).toBe(false);
    expect(now().place).toBe(`${home}/Projects`);

    const third = walk.go("~/nowhere", true);
    walk.stand(`${home}/Music`);
    await answer(`${home}/nowhere`);
    expect(await third).toBe(false);
    expect(now()).toMatchObject({ place: `${home}/Music`, refusal: undefined, going: false });
  });

  it("goes back at once to what it has seen, and looks there once more", async () => {
    const { walk, answer, asked, now } = await atHome();
    void walk.go(`${home}/Projects`);
    await answer(`${home}/Projects`);
    void walk.go(home);
    expect(now()).toMatchObject({ place: home, going: false });
    expect(asked()).toEqual([home]);
  });

  it("tells where it leads until it is there, or has not come in", async () => {
    const { walk, answer, now } = await atHome();
    void walk.go(`${home}/Projects`);
    expect(now()).toMatchObject({ place: home, ahead: `${home}/Projects` });
    await answer(`${home}/Projects`);
    expect(now().ahead).toBeUndefined();
    void walk.go(`${home}/nowhere`);
    expect(now().ahead).toBe(`${home}/nowhere`);
    await answer(`${home}/nowhere`);
    expect(now().ahead).toBeUndefined();
    void walk.go(`${home}/Projects/site`);
    walk.stand(`${home}/Music`);
    expect(now().ahead).toBeUndefined();
  });

  it("does not look into a folder that is only passed by", async () => {
    const { walk, asked } = await atHome();
    walk.stand(`${home}/Closed`, 300);
    await vi.advanceTimersByTimeAsync(200);
    walk.stand(`${home}/Music`, 300);
    await vi.advanceTimersByTimeAsync(299);
    expect(asked()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked()).toEqual([`${home}/Music`]);
    walk.stand(`${home}/Projects`, 300);
    walk.stop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked()).toEqual([`${home}/Music`]);
  });

  it("shows the chosen folder in another view with the way to it, and leaves the folder itself as it was", async () => {
    const { walk, answer, asked, now } = await atHome();
    void walk.look(`${home}/Projects`);
    await answer(`${home}/Projects`);
    walk.stand(`${home}/Projects/site`);
    expect(asked()).toEqual([]);
    walk.show(`${home}/Projects/site`);
    expect(now().place).toBe(`${home}/Projects/site`);
    expect([...now().unfolded]).toEqual([home, `${home}/Projects`]);
    await vi.advanceTimersByTimeAsync(0);
    expect(asked()).toEqual([`${home}/Projects/site`]);
  });

  it("asks once for what it is waiting for already", async () => {
    const { walk, asked, answer, now } = await atHome();
    void walk.look(`${home}/Projects`);
    void walk.look(`${home}/Projects`);
    expect(asked()).toEqual([`${home}/Projects`]);
    expect(now().levels[`${home}/Projects`]).toEqual({ reading: true });
    await answer(`${home}/Projects`);
    expect(now().levels[`${home}/Projects`]).toMatchObject({ reading: false, folders: [{ name: "site" }, { name: "video" }] });
  });

  it("keeps what it has seen when it cannot be read again, and what was refused is asked for when the connection is back", async () => {
    const { walk, answer, asked, now } = await atHome();
    void walk.look(`${home}/Closed`);
    await answer(`${home}/Closed`);
    expect(now().levels[`${home}/Closed`]).toEqual({ problem: "Такой папки нет", reading: false });
    void walk.look(`${home}/Projects`);
    await answer(`${home}/Projects`);
    const { [`${home}/Projects`]: before, ...others } = tree;
    delete tree[`${home}/Projects`];
    void walk.look(`${home}/Projects`);
    await answer(`${home}/Projects`);
    Object.assign(tree, others, { [`${home}/Projects`]: before });
    expect(now().levels[`${home}/Projects`]).toMatchObject({ folders: [{ name: "site" }, { name: "video" }], reading: false });
    walk.again();
    expect(asked()).toEqual([`${home}/Closed`]);
  });

  it("does not lose the chosen folder when the one around it is folded", async () => {
    const { walk, answer, now } = await atHome();
    void walk.go(`${home}/Projects/site`, true);
    await answer(`${home}/Projects/site`);
    await answer(`${home}/Projects`);
    walk.fold(`${home}/Music`);
    expect(now().place).toBe(`${home}/Projects/site`);
    walk.fold(`${home}/Projects`);
    expect(now().place).toBe(`${home}/Projects`);
    expect(now().unfolded.has(`${home}/Projects`)).toBe(false);
    // What was unfolded inside of it is so again when it is unfolded.
    expect(now().unfolded.has(`${home}/Projects/site`)).toBe(true);
  });
});
