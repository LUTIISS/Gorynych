import type { Page } from "@playwright/test";
import type { Settings } from "../../src/api/types.ts";
import { someChronicle } from "../mock/chronicle.ts";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect, SLOWER } from "./setup.ts";

export const thing = (page: Page) => page.getByRole("dialog").getByRole("img");

/** For the tests that go through all places. The last one leaves the Mac as the first one has found it. */
export function chroniclePlaces() {
  let before: Settings = {};
  const has = (core: MockCore, changes: Settings = {}) => {
    core.chronicle = someChronicle();
    core.state.settings = { ...before, chronicleSeen: ["fish", "check"], chronicleTold: ["bun", "fish", "check", "things"], ...changes };
  };
  return [
    {
      name: "the chronicle",
      path: "/chronicle",
      before: (core: MockCore) => {
        before = core.state.settings;
        has(core);
      },
      act: (page: Page) => expect(page.getByText(word("Новое", "New"), { exact: true })).toBeVisible(),
    },
    { name: "all of the chronicle at once", path: "/chronicle", before: (core: MockCore) => has(core, { chronicle: "all" }) },
    {
      name: "a gingerbread in the hand",
      path: "/chronicle?open=deed&for=bun",
      before: (core: MockCore) => has(core),
      act: async (page: Page) => {
        await expect(thing(page)).toHaveAccessibleName(new RegExp(word("Колобок", "The runaway bun")));
        await expect(page.getByRole("dialog").getByRole("button", { name: word("Перевернуть", "Turn over") })).toBeInViewport({ ratio: 1 });
      },
    },
    {
      name: "a new gingerbread, told of in a chat",
      path: "/chat/safari",
      before: (core: MockCore) => {
        has(core, { companion: "gorynych", chronicleTold: ["fish", "check"] });
        // Nobody is told of anything while somebody works there, and in an earlier place somebody was left at it.
        for (const { id } of core.chat("safari").members) core.setMember(id, { state: "idle", queued: 0 });
      },
      act: (page: Page) => expect(page.getByText(word("Испеклось: Колобок", "Baked: The runaway bun"))).toBeVisible({ timeout: 15_000 * SLOWER }),
    },
    { name: "no chronicle", path: "/chronicle", before: (core: MockCore) => has(core, { chronicle: "off" }) },
    {
      name: "a chronicle in which nothing has happened yet",
      path: "/chronicle",
      before: (core: MockCore) => {
        core.chronicle = { done: [], near: [] };
        core.state.settings = before;
      },
    },
  ];
}
