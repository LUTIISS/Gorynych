import type { Page } from "@playwright/test";
import { device, type MockCore } from "../mock/core.ts";
import { word } from "../mock/language.ts";
import { expect } from "./setup.ts";
import type { Place } from "./walk.ts";

const PASSWORD = "зелёный чайник поёт";
/** The longest name that a browser gets from us, on a system with a long one. */
const comer = () => word("Яндекс Браузер на ChromeOS", "Yandex Browser on ChromeOS");
const longName = () => word("Планшет_который_лежит_на_кухне_и_ещё_иногда_в_сумке", "The_tablet_that_lies_in_the_kitchen_and_now_and_then_in_a_bag");

/** At a computer of somebody else, which the Mac does not know any more, whatever was there in the place before. */
async function comeFromOutside(page: Page, core: MockCore) {
  await leave(page, core);
  core.entrance.set(PASSWORD);
  await page.reload();
  await expect(password(page)).toBeVisible();
}

const password = (page: Page) => page.getByLabel(word("Пароль", "Password"), { exact: true });
const goIn = (page: Page) => page.getByRole("button", { name: word("Войти", "Come in"), exact: true }).click();

async function comeWithACode(page: Page, core: MockCore) {
  await comeFromOutside(page, core);
  await password(page).fill(PASSWORD);
  await page.getByRole("button", { name: word("Телефона нет, есть код", "No phone, but a code") }).click();
  await page.getByLabel(word("Код восстановления", "Recovery code")).fill(core.entrance.codes[0]!.code);
  await page.getByRole("checkbox", { name: word("Забыть этот компьютер через час", "Forget this computer in an hour") }).check();
}

/** The places after this one know nothing of it. */
async function leave(page: Page, core: MockCore) {
  await page.context().clearCookies({ domain: new URL(core.phoneUrl).hostname });
  core.entrance.guests.clear();
  core.entrance.end("late");
  core.entrance.password = undefined;
  core.entrance.codes = [];
  core.entrance.shut = false;
  core.devices = core.devices.filter(({ id }) => !id.startsWith("of the family"));
}

function family(core: MockCore) {
  if (core.devices.some(({ id }) => id.startsWith("of the family"))) return;
  core.devices.push(
    device("of the family 1", longName(), { brought: ["of the family 2", "of the family 3"] }),
    device("of the family 2", comer(), { by: "of the family 1" }),
    device("of the family 3", longName(), { by: "of the family 2" }),
  );
}

interface Screen {
  name: string;
  act(page: Page, core: MockCore): Promise<void>;
  /** As in a `Place`. */
  part?: string;
}

/**
 * What whoever comes from outside gets to see, one after another. It is no part of the walk through all screens: WebKit loses its page when a test goes
 * back and forth between the public address and the Mac.
 */
export const strangerScreens = (): Screen[] => [
  { name: "a computer that nobody knows", act: comeFromOutside },
  {
    name: "a computer that waits for a yes",
    act: async (page, core) => {
      await comeFromOutside(page, core);
      await password(page).fill(PASSWORD);
      await goIn(page);
      await expect(page.getByRole("heading", { name: word("Подтверди на телефоне", "Confirm on the phone") })).toBeVisible();
    },
  },
  {
    name: "what is lost",
    act: async (page, core) => {
      await comeWithACode(page, core);
      family(core);
      await goIn(page);
      await expect(page.getByRole("dialog").getByRole("listitem").filter({ hasText: longName() }).first()).toBeVisible();
    },
    part: "[role=dialog]",
  },
  {
    name: "a guest",
    act: async (page, core) => {
      await comeWithACode(page, core);
      await goIn(page);
      await page.getByRole("dialog").getByRole("button", { name: word("Готово", "Done") }).click();
      await expect(page.getByRole("button", { name: word("Выйти", "Leave"), exact: true })).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    },
  },
];

/** The same on the devices of the person. In large letters nobody calls `before`, so each brings all of it in `act`. */
export const entrancePlaces = (): Place[] => [
  {
    name: "whether to let somebody in",
    path: "/board",
    act: async (page, core) => {
      await leave(page, core);
      core.entrance.set(PASSWORD);
      core.entrance.knock(comer(), false);
      core.entrance.knock(comer(), true);
      await expect(page.getByRole("dialog").getByRole("group")).toBeVisible();
    },
    part: "[role=dialog]",
  },
  {
    name: "devices that have let in one another, and a password that somebody knows",
    path: "/settings/devices",
    act: async (page, core) => {
      await leave(page, core);
      core.entrance.set(PASSWORD);
      core.entrance.shut = true;
      family(core);
      await page.reload();
      await expect(page.getByText(comer(), { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: word("Снова впускать по нему", "Let it work again") })).toBeVisible();
    },
  },
  {
    name: "a phone is taken off with whomever it has let in",
    path: "/settings/devices",
    act: async (page, core) => {
      family(core);
      await page.reload();
      await page.getByRole("button", { name: word(`Отключить ${longName()}`, `Disconnect ${longName()}`) }).first().click();
      await expect(page.getByRole("alertdialog").getByRole("checkbox")).toHaveCount(2);
    },
    part: "[role=alertdialog]",
  },
  {
    name: "the letters beside a link",
    path: "/settings/devices?open=device-link",
    act: async (page, core) => {
      await leave(page, core);
      // axe takes what lies below the edge of the window for hidden, also when it can be scrolled to, and then the tick has no words.
      await page.getByRole("dialog").getByRole("checkbox").scrollIntoViewIfNeeded();
    },
    part: "[role=dialog]",
  },
];
