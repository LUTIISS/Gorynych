import type { Page } from "@playwright/test";
import type { MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect } from "./setup.ts";
import { thread } from "./steps.ts";

interface Place {
  name: string;
  path: string;
  /** What the Mac has from here on, also for the places after this one. */
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
  /** Only this part is looked at. What is behind an open menu cannot be reached, and axe does not know it. */
  part?: string;
}

const longWord = () => word("Рабочий_ноутбук_с_очень_длинным_именем_без_единого_пробела_в_нём", "The_laptop_at_work_with_a_very_long_name_and_not_a_single_space_in_it");
const others = (page: Page) => page.getByRole("main").getByRole("region", { name: word("Другие Mac", "Other Macs") });

/** The walks go round twice, so another Mac comes only once. */
function once(core: MockCore) {
  if (core.there.macs.length === 0) core.there.add(longWord());
}

/** A link where one looks for things. */
async function pasteIntoSearch(page: Page, link: string) {
  await page.getByRole("dialog").getByRole("combobox").fill(link);
  await expect(page.getByRole("dialog").getByRole("option")).toHaveCount(1);
}

async function pasteIntoNewChat(page: Page) {
  await page.getByRole("textbox", { name: word("С чего начать", "What to start with") }).fill("https://claude.ai/code/session_01HJKL");
  await expect(page.getByText(word("Это сессия Claude Code", "This is a session of Claude Code"))).toBeVisible();
}

/**
 * Another Mac, for the checks that go through all pages. It goes again with the last place: the others know nothing of it. Each brings what
 * it needs in `act`, because in large letters nobody calls `before`.
 */
export const macPlaces = (): Place[] => [
  {
    name: "a link in the search",
    path: "/chat/safari?open=search",
    act: (page) => pasteIntoSearch(page, "https://claude.ai/code/session_01HJKL"),
  },
  { name: "a link in a new chat", path: "/new", act: pasteIntoNewChat },
  { name: "a page of devices without another Mac", path: "/settings/devices" },
  {
    name: "a link that is none",
    path: "/settings/devices",
    act: async (page) => {
      await others(page).getByRole("textbox").fill("claude.ai/code/session_1");
      await others(page).getByRole("button", { name: word("Подключить Mac", "Connect the Mac") }).click();
      await expect(others(page)).toContainText(word("Это не ссылка Горыныча", "This is no link of Gorynych"));
    },
  },
  {
    name: "another Mac with a long name",
    path: "/settings/devices",
    act: async (page, core) => {
      once(core);
      comesIn(core);
      await page.reload();
      await expect(others(page).getByRole("listitem")).toBeVisible();
      core.devices.pop();
    },
  },
  {
    name: "its chats among the others",
    path: "/chats",
    act: async (page, core) => {
      once(core);
      await page.reload();
      await expect(page.getByRole("main").locator('[data-chat="~mini~draft"]')).toBeVisible();
    },
  },
  {
    name: "a chat of a Mac that sleeps",
    path: "/settings/devices",
    act: async (page, core) => {
      once(core);
      core.there.macs[0]!.state = "away";
      core.there.macs[0]!.since = new Date().toISOString();
      await page.goto(`${core.url}/chat/~mini~draft`);
      await expect(thread(page)).toContainText(word("План из трёх частей", "A plan in three parts"));
    },
  },
  {
    name: "a chat of a Mac to which somebody opens the line",
    path: "/settings/devices",
    act: async (page, core) => {
      once(core);
      Object.assign(core.there.macs[0]!, { state: "away", opened: true });
      await page.reload();
      await expect(others(page).getByRole("listitem")).toContainText(word("вскрывает по дороге", "opens the sealed line"));
      await page.goto(`${core.url}/chat/~mini~draft`);
      const line = page.getByRole("main").getByRole("status").filter({ hasText: word("вскрывает по дороге", "on the way opens the line") });
      await expect(line).toBeVisible();
    },
  },
  {
    name: "a chat of a Mac that does not let this one in any more",
    path: "/settings/devices",
    act: async (page, core) => {
      core.there.macs.splice(0);
      core.there.add(longWord(), { state: "strange" });
      await page.goto(`${core.url}/chat/~mini~draft`);
      await expect(page.getByRole("main")).toContainText(word("больше не пускает этот Mac", "does not let this Mac in any more"));
      // For the places after this one there is no other Mac.
      core.there.macs.splice(0);
    },
  },
];

interface Scene {
  name: string;
  path: string;
  before?(core: MockCore): void;
  act?(page: Page, core: MockCore): Promise<void>;
}

const add = (core: MockCore) => void core.there.add();

/** Another Gorynych that comes in here, among the devices. */
function comesIn(core: MockCore) {
  const day = new Date(Date.now() - 2 * 60_000).toISOString();
  core.devices.push({ id: "other", name: "MacBook", createdAt: day, seenAt: day, current: false, mac: true });
}

/** For the camera. */
export const macScenes: Scene[] = [
  {
    name: "pasted-search",
    path: "/chat/safari?open=search",
    act: (page) => pasteIntoSearch(page, "https://gorynych.tail1.ts.net/connect#0123456789abcdef0123456789abcdef01234567"),
  },
  { name: "pasted-new-chat", path: "/new", act: pasteIntoNewChat },
  {
    name: "macs",
    path: "/settings/devices",
    before: (core) => {
      add(core);
      comesIn(core);
    },
    act: (page) => others(page).scrollIntoViewIfNeeded(),
  },
  { name: "macs-none", path: "/settings/devices", act: (page) => others(page).scrollIntoViewIfNeeded() },
  { name: "macs-chats", path: "/chats", before: add },
  { name: "macs-chat", path: "/chat/~mini~draft", before: add, act: (page) => expect(thread(page)).toContainText(word("План", "A plan")) },
  { name: "macs-asks", path: "/chat/~mini~images", before: add, act: (page) => expect(thread(page).getByRole("button").first()).toBeVisible() },
  {
    name: "macs-away",
    path: "/chat/~mini~draft",
    before: (core) => void core.there.add("Mac mini", { state: "away", since: new Date(Date.now() - 40 * 60_000).toISOString() }),
    act: (page) => expect(thread(page)).toContainText(word("План", "A plan")),
  },
  { name: "macs-opened", path: "/chat/~mini~draft", before: (core) => void core.there.add("Mac mini", { state: "away", opened: true }) },
  {
    name: "macs-opened-settings",
    path: "/settings/devices",
    before: (core) => void core.there.add("Mac mini", { state: "away", opened: true }),
    act: (page) => others(page).scrollIntoViewIfNeeded(),
  },
  { name: "macs-cut-off", path: "/chat/~mini~draft", before: (core) => void core.there.add("Mac mini", { state: "strange" }) },
];
