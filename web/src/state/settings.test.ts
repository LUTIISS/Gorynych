import { beforeEach, describe, expect, it, vi } from "vitest";
import * as calls from "@/api/calls";
import { Problem } from "@/api/request";
import { data } from "./data";
import { notice } from "./notice";
import { applyPush, emptyData } from "./reduce";
import { list, oneOf, setSettings, setting, words, yes } from "./settings";

const theme = () => setting("theme", oneOf(["system", "light", "dark"], "system"));
const push = (settings: Record<string, unknown>) =>
  data.set(applyPush(data.get(), { type: "settings", settings, language: "ru" }).data);

beforeEach(() => {
  data.set(emptyData);
  notice.set(null);
});

describe("a setting", () => {
  it("counts at once and stays when the Mac has taken it", async () => {
    const save = vi.spyOn(calls, "saveSettings").mockResolvedValue({});
    const saved = setSettings({ theme: "dark" });
    expect(theme()).toBe("dark");
    // News of something else, from before the Mac has heard of this change.
    push({ text: "large" });
    expect(theme()).toBe("dark");
    expect(await saved).toBe(true);
    expect(theme()).toBe("dark");
    expect(save).toHaveBeenCalledWith({ theme: "dark" });
  });

  it("goes back with a word about it when the Mac refuses", async () => {
    push({ theme: "light" });
    vi.spyOn(calls, "saveSettings").mockRejectedValue(new Problem("no_connection", "Mac не отвечает"));
    expect(await setSettings({ theme: "dark" })).toBe(false);
    expect(theme()).toBe("light");
    expect(notice.get()?.text).toContain("Mac не отвечает");
  });

  it("keeps the last of two quick changes", async () => {
    const answers: (() => void)[] = [];
    vi.spyOn(calls, "saveSettings").mockImplementation(() => new Promise((done) => answers.push(() => done({}))));
    const [first, second] = [setSettings({ theme: "dark" }), setSettings({ theme: "light" })];
    answers[0]!();
    await first;
    expect(theme()).toBe("light");
    // One after another, so it goes only now.
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]!();
    await second;
    expect(theme()).toBe("light");
  });

  it("is on the Mac as it was chosen last, also when the line hands over the first change after the second one", async () => {
    let kept: Record<string, unknown> = {};
    const underWay: (() => void)[] = [];
    vi.spyOn(calls, "saveSettings").mockImplementation(
      (changes) =>
        new Promise((done) => {
          underWay.push(() => {
            kept = { ...kept, ...changes };
            done({});
          });
        }),
    );
    const both = Promise.all([setSettings({ theme: "dark" }), setSettings({ theme: "light" })]);
    // Of what is under way at the same time the last one arrives first.
    for (let turn = 0; turn < 5; turn += 1) {
      for (const arrives of underWay.splice(0).toReversed()) arrives();
      await new Promise((resolve) => setTimeout(resolve));
    }
    await both;
    expect(kept.theme).toBe("light");
    push(kept);
    expect(theme()).toBe("light");
  });

  it("goes to the Mac also when the change before it has got lost", async () => {
    const save = vi
      .spyOn(calls, "saveSettings")
      .mockRejectedValueOnce(new Problem("no_connection", "Mac не отвечает"))
      .mockResolvedValue({});
    const [first, second] = [setSettings({ theme: "dark" }), setSettings({ text: "large" })];
    expect([await first, await second]).toEqual([false, true]);
    expect(save).toHaveBeenLastCalledWith({ text: "large" });
  });

  it("is the usual one when nothing sensible is stored", () => {
    push({ theme: 5, folded: ["a", 1], name: null, on: "true" });
    expect(theme()).toBe("system");
    expect(setting("folded", list)).toEqual([]);
    expect(setting("folded", list)).toBe(setting("folded", list));
    expect([setting("name", words("x")), setting("on", yes)]).toEqual(["x", false]);
  });
});
