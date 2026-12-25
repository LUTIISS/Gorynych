import { afterEach, expect, it, vi } from "vitest";
import type { ChatEvent } from "@/api/types";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const file = { id: "f", name: "смета.pdf", size: 2048 };
const question: ChatEvent = { seq: 5, chatId: "c", at: "", body: { kind: "user", text: "Посчитай", to: ["a", "b"], files: [file] } };

it("a message that is being changed is there again after the page was loaded anew, with its files and those who were asked", async () => {
  // The history of a tab outlives the page.
  let state: unknown = null;
  const hears: Record<string, () => void> = {};
  const addEventListener = (name: string, hear: () => void) => (hears[name] = hear);
  const history = {
    get state() {
      return state;
    },
    replaceState: (next: unknown) => (state = structuredClone(next)),
  };
  vi.stubGlobal("window", { addEventListener, history, location: { pathname: "/" } });
  vi.stubGlobal("document", { addEventListener, documentElement: { lang: "ru" } });
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  const page = async () => ({ ...(await import("./changing")), ...(await import("@/files/files")), ...(await import("@/state/luggage")) });
  const before = await page();
  before.beginChange(question, ["a", "b", "c"]);
  before.goOnChanging("c", { words: "Посчитай без НДС", to: ["b"] });
  hears.beforeunload!();

  vi.resetModules();
  const after = await page();
  expect(after.way.held.get()[after.filesOfChange(5)]?.files).toMatchObject([{ name: "смета.pdf", state: "there", there: file }]);
  expect(JSON.stringify(state), "it was unpacked").not.toContain("Посчитай");
  hears.pagehide!();
  expect(JSON.stringify(state)).toContain("Посчитай без НДС");
  // The person looks at the page again, and leaves the message as it was.
  hears.pageshow!();
  after.endChange("c");
  hears.pagehide!();
  expect(JSON.stringify(state)).not.toContain("Посчитай");
});
