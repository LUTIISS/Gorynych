import { describe, expect, it } from "vitest";
import { Problem } from "@/api/request";
import { isRefusal, reasonOf } from "./reason";

describe("why nobody can be heard", () => {
  const app = { app: true, mac: true };
  const browser = { app: false, mac: true };
  const phone = { app: false, mac: false };
  const say = (name: string, where = browser) => reasonOf(new DOMException("", name), where);

  it("tells where the microphone is allowed, on this very device", () => {
    const settings = "Системные настройки, Конфиденциальность и безопасность, Микрофон";
    expect(say("NotAllowedError", app)).toContain(settings);
    expect(say("NotAllowedError", app)).toContain("Горыныч");
    expect(say("NotAllowedError", browser)).toContain(settings);
    expect(say("NotAllowedError", browser)).toContain("Браузер");
    expect(say("NotAllowedError", phone)).not.toContain("Системные настройки");
  });

  it("does not mix up a missing microphone, a silent one and everything else", () => {
    const all = ["NotAllowedError", "NotFoundError", "NotReadableError", "AbortError"].map((name) => say(name));
    expect(new Set(all).size).toBe(4);
    expect(reasonOf(new Error("?"), browser)).toBe(say("AbortError"));
  });

  it("knows a refusal, which only the settings can change, from everything else", () => {
    const refusals = ["NotAllowedError", "SecurityError", "NotFoundError", "NotReadableError"].filter((name) => isRefusal(new DOMException("", name)));
    expect(refusals).toEqual(["NotAllowedError", "SecurityError"]);
    expect(isRefusal(new Problem("refused", "Нет связи с Mac"))).toBe(false);
  });

  it("passes on what the Mac has said", () => {
    expect(reasonOf(new Problem("refused", "Запись слишком длинная, больше получаса"), app)).toBe(
      "Запись слишком длинная, больше получаса",
    );
  });
});
