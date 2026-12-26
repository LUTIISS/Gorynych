import { afterEach, expect, it, vi } from "vitest";
import { clock, day, moment } from "./time";

const usual = process.env.TZ;
afterEach(() => {
  if (usual === undefined) delete process.env.TZ;
  else process.env.TZ = usual;
  vi.restoreAllMocks();
});

it("a time is written as the clock of the Mac has it, also after it has travelled with the page open", () => {
  process.env.TZ = "Europe/Moscow";
  expect(clock("2026-12-26T10:05:00Z")).toBe("13:05");
  process.env.TZ = "America/New_York";
  expect(clock("2026-12-26T10:05:00Z")).toBe("05:05");
});

it("a long chat writes hundreds of times without making anything anew for them", () => {
  const now = Date.parse("2026-12-26T10:05:00Z");
  moment("2026-12-20T10:05:00Z", now);
  const made = vi.spyOn(Intl, "DateTimeFormat");
  const slow = [vi.spyOn(Date.prototype, "toLocaleTimeString"), vi.spyOn(Date.prototype, "toLocaleDateString")];
  for (let time = 0; time < 100; time += 1) moment("2026-12-20T10:05:00Z", now);
  for (const one of [made, ...slow]) expect(one).not.toHaveBeenCalled();
});

it("says the year only when it is another one, and nothing at all of what is no time", () => {
  const now = Date.parse("2026-12-26T10:05:00Z");
  expect([day("2026-12-20T10:05:00Z", now), day("2025-12-20T10:05:00Z", now)]).toEqual(["20 дек.", "20 дек. 2025 г."]);
  expect(moment("", now)).toBe(", ");
});
