import { expect, test } from "./desk.ts";
import { begin, connect, lane, say } from "./steps.ts";

// Two services with data of their own, and one page that speaks with only one of them.

test("a chat of another Mac is gone on with here, waits while that one is closed, and leaves when it was disconnected there", async ({
  page,
  browser,
  desk,
  cupboard,
}) => {
  const over = await (await browser.newContext({ locale: "ru-RU" })).newPage();
  await connect(over, cupboard);
  await begin(over, cupboard, ["Claude Основная"], "который раз");
  await expect(lane(over, "Claude")).toContainText("раз 1");

  await connect(page, desk);
  const addresses = new Set<string>();
  page.on("request", (request) => addresses.add(new URL(request.url()).host));
  await page.goto(`${desk.url}/settings/devices`);
  const macs = page.getByRole("region", { name: "Другие Mac" });
  await macs.getByLabel("Ссылка с того Mac").fill(cupboard.link());
  await macs.getByRole("button", { name: "Подключить Mac" }).click();
  await expect(macs.getByRole("listitem")).toContainText("На связи, 1 чат");
  await page.goto(`${desk.url}/chats`);
  await page.getByRole("main").getByRole("link", { name: "который раз" }).click();
  await expect(lane(page, "Claude")).toContainText("раз 1");
  await say(page, "который раз");
  // The same conversation of the same program goes on, and over there one reads it as well.
  await expect(lane(page, "Claude").last()).toContainText("раз 2");
  await expect(lane(over, "Claude").last()).toContainText("раз 2");

  await cupboard.stop("SIGKILL");
  const asleep = page.getByRole("status").filter({ hasText: "спит или без сети" });
  await expect(asleep).toBeVisible({ timeout: 20_000 });
  await expect(lane(page, "Claude").last()).toContainText("раз 2");
  await say(page, "который раз");
  await expect(page.getByText("Ждёт связи")).toBeVisible();
  await cupboard.start();
  await expect(asleep).toHaveCount(0, { timeout: 20_000 });
  await expect(lane(page, "Claude").last()).toContainText("раз 3", { timeout: 20_000 });

  await over.goto(`${cupboard.url}/settings/devices`);
  const guest = over.getByRole("listitem").filter({ hasText: "Видит чаты и пишет в них" });
  await guest.getByRole("button", { name: /^Отключить/ }).click();
  await over.getByRole("alertdialog").getByRole("button", { name: "Отключить", exact: true }).click();
  await expect(guest).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText("больше не пускает этот Mac", { timeout: 20_000 });
  await page.goto(`${desk.url}/chats`);
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByRole("main").getByText("который раз")).toHaveCount(0);
  expect([...addresses], "the page has spoken with its own service only").toEqual([new URL(desk.url).host]);
});
