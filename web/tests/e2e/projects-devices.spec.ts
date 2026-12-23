import { device } from "../mock/core.ts";
import { manyProjects } from "../mock/world.ts";
import { expect, test } from "./setup.ts";

test("a project is added through folders and removed from the list only", async ({ page, core }) => {
  await page.goto(`${core.url}/projects`);
  await page.getByRole("button", { name: "Добавить проект" }).click();
  const dialog = page.getByRole("dialog", { name: "Выбери папку" });
  // The whole home folder is too much for an agent.
  await expect(dialog.getByRole("button", { name: /^Добавить/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Открыть папку Projects" }).click();
  await expect(dialog.getByRole("listitem").filter({ hasText: "fugue" })).toContainText("Уже в списке");
  await dialog.getByRole("button", { name: "Открыть папку archive" }).click();
  await expect(dialog.getByText("В этой папке нет других папок.")).toBeVisible();
  await dialog.getByRole("button", { name: "Добавить «archive»" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("~/Projects/archive")).toBeVisible();
  expect(core.sent("POST /api/projects")[0]!.body).toEqual({ path: "/Users/me/Projects/archive" });

  await page.getByRole("button", { name: "Убрать archive" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Убрать «archive» из списка?" });
  await expect(confirm).toContainText("Папка на диске останется");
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

test("a drive of the Mac is opened like a folder and keeps its name", async ({ page, core }) => {
  await page.goto(`${core.url}/projects?open=folders`);
  const dialog = page.getByRole("dialog", { name: "Выбери папку" });
  await dialog.getByRole("button", { name: "Открыть Диск HDD" }).click();
  await expect(dialog.getByText("/Volumes/HDD", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Добавить «Диск HDD»" })).toBeVisible();
  await dialog.getByRole("button", { name: "Открыть папку archive" }).click();
  await expect(dialog.getByRole("button", { name: "Добавить «archive»" })).toBeVisible();
  await dialog.getByRole("button", { name: "Выше" }).click();
  await expect(dialog.getByRole("button", { name: "Добавить «Диск HDD»" })).toBeVisible();
  await dialog.getByRole("button", { name: "Выше" }).click();
  await expect(dialog.getByRole("button", { name: "Открыть папку Projects" })).toBeVisible();
});

test("a folder that does not open says why and leaves the person where they were", async ({ page, core }) => {
  await page.goto(`${core.url}/projects?open=folders`);
  const dialog = page.getByRole("dialog", { name: "Выбери папку" });
  await dialog.getByRole("button", { name: "Открыть папку Downloads" }).click();
  await expect(dialog.getByText("macOS не пускает Fugue в эту папку")).toBeVisible();
  await dialog.getByRole("button", { name: "Открыть папку Projects" }).click();
  await expect(dialog.getByRole("button", { name: "Открыть папку recipes" })).toBeVisible();
  await expect(dialog.getByText("macOS не пускает Fugue в эту папку")).toHaveCount(0);
});

test("a link for a new device is shown as a code, counts down, and tells when it was used", async ({ page, core }) => {
  await page.goto(`${core.url}/devices`);
  await page.getByRole("button", { name: "Подключить устройство" }).click();
  const dialog = page.getByRole("dialog", { name: "Подключить устройство" });
  await expect(dialog.getByRole("img", { name: "QR-код со ссылкой подключения" })).toBeVisible();
  await expect(dialog.getByText(/^Действует ещё (5:00|4:\d\d)$/)).toBeVisible();
  await expect(dialog.getByText("https://hq.example.com/connect#")).toBeVisible();
  await expect(dialog).toContainText("Наведи камеру нового устройства на код");
  expect(core.sent("POST /api/devices/link")).toHaveLength(1);

  // The dialog has to have seen the list before somebody joins, to know who is new. The first request is of the page
  // behind it, and the dialog asks for the second time only when it has read the first answer.
  await expect.poll(() => core.sent("GET /api/devices").length).toBeGreaterThan(2);
  core.devices.push(device("watch", "iPad в сумке"));
  await expect(dialog.getByText("Подключено: iPad в сумке")).toBeVisible();
  await dialog.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "iPad в сумке" })).toBeVisible();
});

test("while other devices cannot reach the Mac, the link is only for a browser on it, without a code for a camera", async ({
  page,
  core,
}) => {
  core.address = core.url;
  await page.goto(`${core.url}/devices?open=device-link`);
  const dialog = page.getByRole("dialog", { name: "Подключить устройство" });
  await expect(dialog).toContainText("Пока подключить можно только браузер на этом Mac");
  await expect(dialog.getByText(`${core.url}/connect#`)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Скопировать ссылку" })).toBeVisible();
  await expect(dialog.getByText(/^Действует ещё 4:\d\d$/)).toBeVisible();
  await expect(dialog.getByRole("img")).toHaveCount(0);
  await expect(dialog).not.toContainText("камеру");
});

test("an old link is replaced by a new one", async ({ page, core }) => {
  core.linkLives = 1500;
  await page.goto(`${core.url}/devices?open=device-link`);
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
  await page.goto(`${core.url}/devices?open=device-link`);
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
  await page.goto(`${core.url}/devices`);
  await expect(page.getByRole("listitem").filter({ hasText: "Mac" })).toContainText("Это устройство");
  await expect(page.getByRole("listitem").filter({ hasText: "iPad на кухне" })).toContainText("На связи вчера");
  await page.getByRole("button", { name: "Отключить iPad на кухне" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Отключить" }).click();
  await expect(page.getByText("iPad на кухне")).toHaveCount(0);

  await page.getByRole("button", { name: "Отключить Mac" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Fugue здесь сразу закроется");
  await page.getByRole("alertdialog").getByRole("button", { name: "Отключить" }).click();
  await expect(page.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible();
});

test("a list of devices that did not load can be asked for again", async ({ page, core }) => {
  core.failures.push({ request: "GET /api/devices", how: "refuse", problem: "Хранилище занято", times: 2 });
  await page.goto(`${core.url}/devices`);
  await expect(page.getByText("Список не загрузился")).toBeVisible();
  await expect(page.getByText("Хранилище занято")).toBeVisible();
  core.failures.length = 0;
  await page.getByRole("button", { name: "Повторить" }).click();
  await expect(page.getByText("iPad на кухне")).toBeVisible();
});
