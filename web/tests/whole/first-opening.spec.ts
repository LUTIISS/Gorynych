import { devices } from "@playwright/test";
import { expect, test } from "./desk.ts";
import { linkForPhone } from "./steps.ts";

// Apart from the others from outside, which only Chrome can do: here the engine of the iPhone is what matters.
test("the very first opening from the Home Screen heals by itself when the way breaks after its first words", async ({
  page,
  desk,
  browser,
}) => {
  const link = await linkForPhone(page, desk);
  const { defaultBrowserType: _, ...iphone } = devices["iPhone 15"];
  const context = await browser.newContext({ ...iphone, ignoreHTTPSErrors: true, locale: "ru-RU" });
  const far = await context.newPage();
  // No script of the page comes through any more, except to the service worker, which its first words then call.
  await far.route(/\/assets\/index-.+\.js$/, (route) => route.abort());
  await far.goto(new URL("/", link).href);
  await expect(far.getByText("Mac отвечает медленно. Горыныч откроется сам.")).toBeVisible();
  await expect(far.getByRole("heading", { name: "Это устройство не подключено" })).toBeVisible({ timeout: 20_000 });
  await context.close();
});
