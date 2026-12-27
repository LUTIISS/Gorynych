import type { Page } from "@playwright/test";
import { deck, DECK, nameIn, says, seenIn } from "./paper-steps.ts";
import { expect, test } from "./setup.ts";

// On a phone a file is given to another app by the sheet of iOS. That opens only right after a press, and over a weak line the file takes longer.

const button = (page: Page) => seenIn(page).getByRole("banner").getByRole("button", { name: /Поделиться|Готовлю файл|Файл готов/ });

/** Writes down what was handed over. `late`: the moment after the press has passed. */
async function withSheet(page: Page) {
  await page.addInitScript(() => {
    const shared: { name: string; size: number; type: string }[] = [];
    Object.assign(window, { shared, isLate: false });
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", {
      async value({ files }: { files: File[] }) {
        const page = window as unknown as { isLate: boolean };
        if (page.isLate) {
          page.isLate = false;
          throw new DOMException("too late", "NotAllowedError");
        }
        shared.push(...files.map(({ name, size, type }) => ({ name, size, type })));
      },
    });
  });
}
const shared = (page: Page) => page.evaluate(() => (window as unknown as { shared: { name: string; type: string }[] }).shared);

test.beforeEach(({ isMobile }) => {
  test.skip(!isMobile, "elsewhere a file is saved");
});

test("a file is there before anybody presses, so that one press hands it over", async ({ page, core }) => {
  await withSheet(page);
  deck(core);
  says(core, DECK);
  await page.goto(`${core.url}/chat/safari`);
  const came = page.waitForResponse((answer) => answer.url().includes("save=true"));
  await nameIn(page, "RU_AIK").click();
  await (await came).finished();
  await button(page).click();
  await expect.poll(() => shared(page)).toMatchObject([{ name: DECK.split("/").at(-1), type: "application/pdf" }]);
  expect(core.sent("save=true"), "it has come once").toHaveLength(1);
});

test("over a weak line the button says how far it is, and waits for one more press", async ({ page, core }) => {
  await withSheet(page);
  deck(core);
  says(core, DECK);
  let letGo = () => {};
  const line = new Promise<void>((go) => (letGo = go));
  await page.route(/save=true/, async (route) => {
    await line;
    await route.fallback();
  });
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").click();
  await button(page).click();
  await expect(button(page)).toHaveText(/^\d+ %/);
  await expect(button(page)).toBeEnabled();
  await page.evaluate(() => Object.assign(window, { isLate: true }));
  letGo();
  await expect(button(page)).toHaveAccessibleName("Файл готов, поделиться");
  expect(await shared(page)).toEqual([]);
  await button(page).click();
  await expect.poll(async () => (await shared(page)).length).toBe(1);
});

test("a line that has broken says so, and the next press begins anew", async ({ page, core }) => {
  await withSheet(page);
  deck(core);
  says(core, DECK);
  await page.route(/save=true/, (route) => route.abort());
  await page.goto(`${core.url}/chat/safari`);
  await nameIn(page, "RU_AIK").click();
  await button(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "связ" })).toBeVisible();
  await page.unroute(/save=true/);
  await button(page).click();
  await expect.poll(async () => (await shared(page)).length).toBe(1);
});
