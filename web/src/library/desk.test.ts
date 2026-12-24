import { describe, expect, it } from "vitest";
import type { SkillChange } from "@/api/calls";
import { Problem } from "@/api/request";
import type { OpenedSkill } from "@/api/types";
import { createDesk, type Draft, isOld } from "./desk";

const opened = (version: string, text: string) => ({ version, text }) as OpenedSkill;

/** A pretend Mac: the test says when and what it answers. */
function mac() {
  const asked: { change: SkillChange; answer(now: OpenedSkill): Promise<void>; refuse(problem: Problem): Promise<void> }[] = [];
  const saved: string[] = [];
  const changed: string[] = [];
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve));
  const desk = createDesk({
    save: (_key, change) =>
      new Promise((resolve, reject) =>
        asked.push({
          change,
          answer: (now) => (resolve(now), settled()),
          refuse: (problem) => (reject(problem), settled()),
        }),
      ),
    saved: (key, { version }) => saved.push(`${key} ${version}`),
    changed: (key) => changed.push(key),
  });
  const draft = (): Draft | undefined => desk.drafts.get().a;
  return { desk, asked, saved, changed, draft };
}

const first = opened("1", "Раз\n");

describe("writing in a skill", () => {
  it("is a draft until it is saved, and none when the words are the same again", () => {
    const { desk, draft } = mac();
    desk.edit("a", first, (text) => `${text}Два\n`);
    desk.edit("a", first, (text) => `${text}Три\n`);
    desk.note("a", "короче");
    expect(draft()).toEqual({ text: "Раз\nДва\nТри\n", was: "1", note: "короче", problem: undefined });
    desk.edit("a", first, () => "Раз\n");
    expect(draft()).toBeUndefined();
  });

  it("goes to the Mac with the version it was begun from and a word about it", async () => {
    const { desk, asked, saved, draft } = mac();
    desk.edit("a", first, () => "Два\n");
    desk.note("a", " короче ");
    const done = desk.save("a", first);
    expect(asked[0]!.change).toEqual({ text: "Два\n", was: "1", note: "короче" });
    expect(draft()?.isSaving).toBe(true);
    // One press is enough.
    expect(await desk.save("a", first)).toBeUndefined();
    expect(asked).toHaveLength(1);
    await asked[0]!.answer(opened("2", "Два\n"));
    expect(await done).toBe("written");
    expect([saved, draft()]).toEqual([["a 2"], undefined]);
  });

  it("loses nothing of what is written while it is being saved", async () => {
    const { desk, asked, draft } = mac();
    desk.edit("a", first, () => "Два\n");
    void desk.save("a", first);
    desk.edit("a", first, (text) => `${text}Три\n`);
    await asked[0]!.answer(opened("2", "Два\n"));
    expect(draft()).toEqual({ text: "Два\nТри\n", was: "2", note: "" });
  });

  it("stays when the Mac refuses, with the reason beside it, and can be saved again", async () => {
    const { desk, asked, draft } = mac();
    desk.edit("a", first, () => "Два\n");
    const done = desk.save("a", first);
    await asked[0]!.refuse(new Problem("refused", "Нет места на диске"));
    expect(await done).toBe("refused");
    expect(draft()).toMatchObject({ text: "Два\n", was: "1", isSaving: false, problem: "Нет места на диске" });
    desk.edit("a", first, (text) => `${text}Три\n`);
    expect(draft()?.problem).toBeUndefined();
    void desk.save("a", first);
    expect(asked).toHaveLength(2);
  });

  it("keeps the ends of lines that the file had", async () => {
    const { desk, asked, draft } = mac();
    const windows = opened("1", "Раз\r\nДва\r\n");
    desk.edit("a", windows, (text) => text);
    expect(draft()).toBeUndefined();
    desk.edit("a", windows, (text) => text.replace("Два", "Три"));
    void desk.save("a", windows);
    expect(asked[0]!.change.text).toBe("Раз\r\nТри\r\n");
  });
});

describe("a skill that somebody else has changed meanwhile", () => {
  it("is not written over: what is there now is read, and the draft stays", async () => {
    const { desk, asked, changed, draft } = mac();
    desk.edit("a", first, () => "Мой\n");
    const done = desk.save("a", first);
    await asked[0]!.refuse(new Problem("changed", "Скилл изменился, пока ты его правил"));
    expect(await done).toBe("changed");
    expect(changed).toEqual(["a"]);
    expect(draft()).toMatchObject({ text: "Мой\n", was: "1", isSaving: false });
    expect(draft()?.problem).toBeUndefined();
    const second = opened("2", "Чужой\n");
    expect([isOld(draft(), first), isOld(draft(), second), isOld(undefined, second)]).toEqual([false, true, false]);
  });

  it("is written over when the person has seen it and says so, from the version that was seen", async () => {
    const { desk, asked, draft } = mac();
    desk.edit("a", first, () => "Мой\n");
    const second = opened("2", "Чужой\n");
    // To go on writing does not mean to have agreed.
    desk.edit("a", second, (text) => `${text}Ещё\n`);
    void desk.save("a", second);
    expect(asked[0]!.change.was).toBe("1");
    await asked[0]!.refuse(new Problem("changed", "Скилл изменился"));
    void desk.save("a", second, true);
    expect(asked[1]!.change).toMatchObject({ text: "Мой\nЕщё\n", was: "2" });
    await asked[1]!.answer(opened("3", "Мой\nЕщё\n"));
    expect(draft()).toBeUndefined();
  });

  it("keeps a draft that has become the same as what is there, until the person says which one it is", () => {
    const { desk, draft } = mac();
    desk.edit("a", first, () => "Мой\n");
    desk.edit("a", opened("2", "Чужой\n"), () => "Чужой\n");
    expect(draft()).toMatchObject({ text: "Чужой\n", was: "1" });
  });

  it("does not lose the words when the copy they were written in is gone", () => {
    const { desk } = mac();
    desk.edit("copy", first, () => "Мой\n");
    desk.move("copy", "a");
    expect(Object.keys(desk.drafts.get())).toEqual(["a"]);
    // The other one has another version, so the person will see both texts.
    expect(isOld(desk.drafts.get().a, opened("7", "Главный\n"))).toBe(true);
    desk.edit("copy", first, () => "Ещё\n");
    desk.move("copy", "a");
    expect(desk.drafts.get().copy?.text).toBe("Ещё\n");
  });

  it("gives back what was dropped by mistake", () => {
    const { desk, draft } = mac();
    desk.edit("a", first, () => "Мой\n");
    const dropped = desk.drop("a")!;
    expect(draft()).toBeUndefined();
    desk.put("a", dropped);
    expect(draft()?.text).toBe("Мой\n");
    expect(desk.drop("b")).toBeUndefined();
  });
});
