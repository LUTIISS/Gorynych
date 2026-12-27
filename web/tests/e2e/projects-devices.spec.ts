import type { Locator } from "@playwright/test";
import { device, type MockCore } from "../mock/core.ts";
import { manyProjects } from "../mock/world.ts";
import { folderDialog, openFolder, takeButton } from "./folder-steps.ts";
import { expect, test } from "./setup.ts";

test("a project is added through folders and removed from the list only", async ({ page, core }) => {
  await page.goto(`${core.url}/projects`);
  await page.getByRole("button", { name: "Добавить проект" }).click();
  await openFolder(page, "Projects");
  await openFolder(page, "archive");
  await takeButton(page).click();
  await expect(folderDialog(page)).toHaveCount(0);
  await expect(page.getByText("~/Projects/archive")).toBeVisible();
  expect(core.sent("POST /api/projects")[0]!.body).toEqual({ path: "/Users/me/Projects/archive" });

  await page.getByRole("list", { name: "Проекты" }).getByRole("button", { name: "Действия с проектом archive" }).click();
  await page.getByRole("menuitem", { name: "Убрать из списка" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Убрать «archive» из списка?" });
  await expect(confirm).toContainText("Папка на диске и чаты останутся");
  await confirm.getByRole("button", { name: "Убрать" }).click();
  await expect(page.getByText("~/Projects/archive")).toHaveCount(0);
});

test("many projects are searched, and each leads to its chats", async ({ page, core }) => {
  await page.goto(`${core.url}/projects`);
  const rows = page.getByRole("list", { name: "Проекты" }).getByRole("listitem");
  await expect(rows).toHaveCount(3);
  const find = page.getByRole("searchbox", { name: "Найти проект" });
  await expect(find).toHaveCount(0);
  core.state.projects.push(...manyProjects());
  core.push({ type: "projects", projects: core.state.projects });
  await expect(rows).toHaveCount(9);
  await find.fill("ракета");
  await expect(page.getByText("Такого проекта нет.")).toBeVisible();
  await find.fill("site");
  await expect(rows).toHaveText([/^studio-site/]);
  await expect(rows.locator("mark")).toHaveText("site");
  // Those in the archive and in the trash are not counted.
  await rows.getByRole("link", { name: "1 чат, проект studio-site" }).click();
  await expect(page).toHaveURL(`${core.url}/chats?project=studio-site`);
});

test("a link for a new device is shown as a code, counts down, and tells when it was used", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/devices`);
  await page.getByRole("button", { name: "Подключить устройство" }).click();
  const dialog = page.getByRole("dialog", { name: "Подключить устройство" });
  await expect(dialog.getByRole("img", { name: "QR-код со ссылкой подключения" })).toBeVisible();
  await expect(dialog.getByText(/^Действует ещё (5:00|4:\d\d)$/)).toBeVisible();
  await expect(dialog.getByText("https://hq.example.com/connect#")).toBeVisible();
  await expect(dialog).toContainText("Наведи камеру нового устройства на код");
  expect(core.sent("POST /api/devices/link")).toHaveLength(1);

  // The page and the dialog have the list, and after that nobody asks for it again and again.
  await expect.poll(() => core.sent("GET /api/devices").length).toBe(2);
  await page.waitForTimeout(300);
  core.devices.push(device("watch", "iPad в сумке"));
  core.push({ type: "devices" });
  // From outside the link is only the beginning.
  await expect(dialog.getByText("Подключается: iPad в сумке")).toBeVisible();
  await expect(dialog).toContainText("Закончи на нём: осталось подтвердить, что это ты.");
  await dialog.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "iPad в сумке" })).toBeVisible();
});

test("an old link is replaced by a new one", async ({ page, core }) => {
  core.linkLives = 1500;
  await page.goto(`${core.url}/settings/devices?open=device-link`);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Ссылка больше не действует")).toBeVisible();
  await expect(dialog.getByRole("img")).toHaveCount(0);
  core.linkLives = 60_000;
  await dialog.getByRole("button", { name: "Сделать новую" }).click();
  await expect(dialog.getByRole("img")).toBeVisible();
});

test("the link can be copied where the browser gives no access to the clipboard", async ({ page, core }) => {
  // So it is when the page is opened by the address of the Mac in the local network.
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.goto(`${core.url}/settings/devices?open=device-link`);
  await page.evaluate(() => {
    document.addEventListener("copy", () => {
      (window as unknown as { copied: string }).copied = document.activeElement instanceof HTMLTextAreaElement
        ? document.activeElement.value
        : "";
    });
  });
  await page.getByRole("button", { name: "Скопировать ссылку" }).click();
  await expect(page.getByRole("button", { name: "Скопировано" })).toBeVisible();
  const copied = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  expect(copied).toContain("https://hq.example.com/connect#");
  expect(core.codes.has(copied.split("#")[1]!)).toBe(true);
});

test("a device is disconnected after a question, and this one goes to the calm screen", async ({ page, core }) => {
  await page.goto(`${core.url}/settings/devices`);
  await expect(page.getByRole("listitem").filter({ has: page.getByText("Mac", { exact: true }) })).toContainText("Это устройство");
  await expect(page.getByRole("listitem").filter({ hasText: "iPad на кухне" })).toContainText("На связи вчера");
  await page.getByRole("button", { name: "Отключить iPad на кухне" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("и в Safari, и на экране «Домой»");
  await page.getByRole("alertdialog").getByRole("button", { name: "Отключить" }).click();
  await expect(page.getByText("iPad на кухне")).toHaveCount(0);

  await page.getByRole("button", { name: "Отключить Mac" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Горыныч здесь сразу закроется");
  await page.getByRole("alertdialog").getByRole("button", { name: "Отключить" }).click();
  await expect(page.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible();
});

/** A phone, whom it has let in, and whom that one has let in. */
function pushFamily(core: MockCore) {
  core.devices.push(
    device("phone", "iPhone в поезде", { brought: ["laptop", "tablet"] }),
    device("laptop", "Chrome на Windows", { by: "phone", brought: ["tablet"] }),
    device("tablet", "iPad в сумке", { by: "laptop" }),
  );
}

test("before a phone is taken off it is said whom it has let in, and they go with it unless the person wants them to stay", async ({ page, core }) => {
  pushFamily(core);
  await page.goto(`${core.url}/settings/devices`);
  const line = (name: string) => page.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
  await expect(line("Chrome на Windows")).toContainText("Впустили с «iPhone в поезде»");
  await page.getByRole("button", { name: "Отключить iPhone в поезде", exact: true }).click();
  const others = page.getByRole("alertdialog").getByRole("group", { name: "С него впустили ещё" });
  const [laptop, tablet] = ["Chrome на Windows", "iPad в сумке"].map((name) => others.getByRole("checkbox", { name })) as [Locator, Locator];
  await expect(laptop).toBeChecked();
  await expect(others).toContainText(/Подключено \d+ [а-я]+\.?, \d\d:\d\d/);
  await tablet.uncheck();
  await page.getByRole("alertdialog").getByRole("button", { name: "Отключить" }).click();
  await expect(line("iPhone в поезде")).toHaveCount(0);
  expect(core.devices.map(({ id }) => id)).not.toEqual(expect.arrayContaining(["laptop"]));
  // Whoever was let in by somebody who is gone says so from now on.
  await expect(line("iPad в сумке")).toContainText("Впустили с устройства, которого здесь уже нет");
});

test("whoever leaves with this device takes nobody along without being asked for it", async ({ page, core }) => {
  core.devices[0]!.brought = ["laptop"];
  core.devices.push(device("laptop", "Chrome на Windows", { by: core.devices[0]!.id }));
  await page.goto(`${core.url}/settings/devices`);
  await page.getByRole("button", { name: `Отключить ${core.devices[0]!.name}` }).click();
  await expect(page.getByRole("alertdialog").getByRole("checkbox", { name: "Chrome на Windows" })).not.toBeChecked();
  await page.getByRole("alertdialog").getByRole("button", { name: "Отключить" }).click();
  await expect(page.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible();
  expect(core.devices.map(({ id }) => id)).toContain("laptop");
});

test("in the app, before anything was connected, the page says so instead of showing an empty box", async ({ page, core }) => {
  await page.route("**/api/devices", (route) => route.fulfill({ json: [] }));
  await page.goto(`${core.url}/settings/devices`);
  await expect(page.getByText("Пока только окно на этом Mac.")).toBeVisible();
});

test("a list of devices that did not load can be asked for again", async ({ page, core }) => {
  core.failures.push({ request: "GET /api/devices", how: "refuse", problem: "Хранилище занято", times: 2 });
  await page.goto(`${core.url}/settings/devices`);
  await expect(page.getByText("Список не загрузился")).toBeVisible();
  await expect(page.getByText("Хранилище занято")).toBeVisible();
  core.failures.length = 0;
  await page.getByRole("button", { name: "Повторить" }).click();
  await expect(page.getByText("iPad на кухне")).toBeVisible();
});
