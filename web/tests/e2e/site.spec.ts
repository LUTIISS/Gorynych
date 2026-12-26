import { finished } from "../mock/briefs.ts";
import { install, letIn, test } from "./face-steps.ts";
import { openOverview, overview } from "./overview-steps.ts";
import { expect } from "./setup.ts";
import { lanes } from "./steps.ts";

const HOME = "gorynych";
/** Where the pretended Mac shows a site. The real one has another port for them. */
const SITE = "/a-site-of-the-mac";

test.describe("a site of the Mac on a phone", () => {
  test.beforeEach(async ({ context, core, phone }) => {
    await letIn(context, core, phone);
    core.servers.run(HOME, "npm run dev", { ports: [5173], chatId: "safari" });
  });

  test("opens in a new tab with a press on its address", async ({ page, core }) => {
    await page.goto(`${core.phoneUrl}/chat/safari`);
    await openOverview(page, "Серверы");
    const opening = page.waitForEvent("popup");
    await overview(page).getByRole("button", { name: "localhost:5173" }).click();
    const site = await opening;
    await expect(site).toHaveURL(`${core.phoneUrl}${SITE}/5173/`);
    expect(await site.evaluate(() => window.opener)).toBeNull();
    expect(core.sent("POST /api/sites").map(({ body }) => body)).toEqual([{ project: HOME, port: 5173, way: "/" }]);
    await expect(overview(page)).toBeVisible();
  });

  test("opens from the words of an agent, at the very place that they name", async ({ page, core }) => {
    core.actor("safari").say("Готово: [витрина](http://localhost:5173/shop?page=2#top), а почта на http://localhost:8025.");
    await page.goto(`${core.phoneUrl}/chat/safari`);
    const answer = lanes(page, "Claude").last();
    const opening = page.waitForEvent("popup");
    await answer.getByRole("link", { name: "витрина" }).click();
    await expect(await opening).toHaveURL(`${core.phoneUrl}${SITE}/5173/shop?page=2#top`);

    // Nobody is at the other one. The new tab goes away again, and the reason is told.
    await answer.getByRole("link", { name: "http://localhost:8025" }).click();
    await expect(page.getByText("На этом порту у проекта сейчас ничего не работает")).toBeVisible();
    await expect.poll(() => page.context().pages().length).toBe(2);
  });

  test("opens from the overview, where it is told what to look at", async ({ page, core }) => {
    finished(core);
    const [first, ...others] = core.briefs.brief("safari").check!;
    core.briefs.put("safari", { check: [{ ...first!, open: "http://localhost:5173/tabs" }, ...others] });
    await page.goto(`${core.phoneUrl}/chat/safari`);
    await openOverview(page, "Чат");
    const opening = page.waitForEvent("popup");
    await overview(page).getByTitle("http://localhost:5173/tabs").click();
    await expect(await opening).toHaveURL(`${core.phoneUrl}${SITE}/5173/tabs`);
  });

  test("comes up over the app on the Home Screen, which has no tabs", async ({ page, core, context, phone }) => {
    await install(page);
    await letIn(context, core, phone);
    await page.goto(`${core.phoneUrl}/chat/safari`);
    await openOverview(page, "Серверы");
    await overview(page).getByRole("button", { name: "localhost:5173" }).click();
    await expect(page).toHaveURL(`${core.phoneUrl}${SITE}/5173/`);
    expect(context.pages()).toHaveLength(1);
  });
});

test("on the Mac itself its address leads there as always", async ({ page, core }) => {
  core.servers.run(HOME, "npm run dev", { ports: [5173], chatId: "safari" });
  core.actor("safari").say("Готово: http://localhost:5173/shop");
  await page.goto(`${core.url}/chat/safari`);
  await expect(lanes(page, "Claude").last().getByRole("link", { name: "http://localhost:5173/shop" })).toHaveAttribute("href", "http://localhost:5173/shop");
  expect(core.sent("POST /api/sites")).toEqual([]);
});
