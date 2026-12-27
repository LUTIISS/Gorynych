import type { Page } from "@playwright/test";
import { leaves, line, modeButton, openBounds, panel, someRefusals } from "./bounds-places.ts";
import { expect, test } from "./setup.ts";
import { lanes, messages } from "./steps.ts";

const lane = (page: Page) => lanes(page, "Claude").last();
const asked = (page: Page) => page.getByRole("region", { name: /просит разрешения/ });
const allow = (page: Page, what: string) => page.getByRole("button", { name: `Разрешить: ${what}`, exact: true });
const once = (page: Page) => page.getByRole("menuitem", { name: /^Один раз/ });
const here = (page: Page) => page.getByRole("menuitem", { name: /^В этом чате/ });

test("what an agent leaves alone comes with the line, and each of it can be switched", async ({ page, core }) => {
  await page.goto(`${core.url}/chat/video?open=bounds&for=chats%2Fvideo`);
  const all = panel(page).getByRole("list", { name: "Чего не трогает" }).getByRole("switch");
  await expect(all).toHaveCount(8);
  await expect(all.and(page.getByRole("switch", { checked: true })), "nothing is held back while nothing is set").toHaveCount(0);
  await line(page, "Ветка на GitHub").check();
  await expect(all.and(page.getByRole("switch", { checked: true }))).toHaveCount(6);
  await expect(leaves(page, "Интернет")).not.toBeChecked();

  await leaves(page, "Ветку main").click();
  await leaves(page, "Интернет").click();
  await expect.poll(() => core.state.bounds.chats.video).toEqual({ finish: "branch", never: { main: false, web: true } });
  const sums = panel(page).getByRole("definition");
  await expect(sums.first(), "whoever works on main wants no other branch").toHaveText("правки, коммит в текущей ветке, push");
  await expect(line(page, "Push на GitHub")).toBeChecked();
  await expect(sums.nth(1)).toHaveText(/^пул-реквест, слияние, необратимое, .+, интернет$/);
  // The same as without it is not kept, so it goes on following the line and the project.
  await leaves(page, "Ветку main").click();
  await leaves(page, "Интернет").click();
  await expect.poll(() => core.state.bounds.chats.video).toEqual({ finish: "branch" });

  // What the project says holds here, until the chat says something else.
  core.fences.keep("projects", core.chat("video").projectId, { never: { packages: true, lose: false } });
  await expect(leaves(page, "Зависимости")).toBeChecked();
  await expect(leaves(page, "Необратимое")).not.toBeChecked();
  await leaves(page, "Зависимости").click();
  await expect.poll(() => core.state.bounds.chats.video).toEqual({ finish: "branch", never: { packages: false } });
});

test("where the app cannot hold a program to it, that is said", async ({ page, core }) => {
  core.setMember(core.actor("video").id, { mode: "full" });
  await page.goto(`${core.url}/chat/video?open=bounds&for=chats%2Fvideo`);
  await expect(panel(page).getByText("В режимах «Решает сам» и «Без вопросов» это держит само приложение")).toBeVisible();
  await expect(leaves(page, "Ключи и пароли"), "Claude asks about them").not.toContainText("только просьба");
  await expect(panel(page).getByText("Исключение")).toHaveCount(0);
  await expect(leaves(page, "Деньги")).toContainText("Это только просьба: приложению не видно, что стоит денег.");
  await panel(page).getByRole("radio", { name: "Везде", exact: true }).check();
  await expect(leaves(page, "Ключи и пароли")).toContainText("Для Antigravity это только просьба.");
  await expect(panel(page).getByText("Исключение Antigravity: что ты разрешил навсегда в нём самом, он сделает и за границами.")).toBeVisible();
  core.setMember(core.actor("video").id, { mode: "program" });
  await panel(page).getByRole("radio", { name: "Этот чат", exact: true }).check();
  await expect(panel(page).getByText("В этом режиме границы только просьба")).toBeVisible();
});

test("what goes too far is a quiet line in the chat, and one press allows it after all", async ({ page, core }) => {
  someRefusals(core, "video");
  await page.goto(`${core.url}/chat/video`);
  const refused = lane(page).getByText("Не сделано: git push origin main. Границы запрещают трогать main.");
  await expect(refused).toBeVisible();
  await expect(lane(page).getByText("с ошибкой"), "that it has failed says nothing more").toHaveCount(0);
  await expect(asked(page), "nobody has to hurry").toHaveCount(0);

  await allow(page, "git push origin main").click();
  await once(page).click();
  await expect(page.getByText("Разрешено: git push origin main")).toBeVisible();
  // The agent hears it as a message. Here it would only cut its answer in two.
  await expect(messages(page).filter({ hasText: "Разрешаю" })).toHaveCount(0);
  await expect(refused).toHaveCount(0);
  await expect(allow(page, "git push origin main")).toHaveCount(0);
  expect(core.sent("POST /api/refusals").at(-1)!.body).toEqual({ always: false });

  // A person looks at every merge, and what could not be read is written anew by the agent.
  await allow(page, "gh pr merge 42").click();
  await expect(once(page)).toBeVisible();
  await expect(here(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByText("Команду не разобрать, она может зайти за границы.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Разрешить: echo/ })).toHaveCount(0);
});

test("what is allowed for the chat moves its line, and the mode says so at once", async ({ page, core }) => {
  const actor = core.actor("video");
  core.setMember(actor.id, { mode: "full" });
  core.fences.keep("everywhere", "", { finish: "commit" });
  actor.refused({ tool: "Команда", title: "gh pr create --draft --fill", beyond: ["draft"] });
  actor.refused({ tool: "Команда", title: "gh pr create --draft --fill", beyond: ["draft"] });
  actor.say("Коммит готов, пул-реквест не открыт.");
  actor.finish();
  await page.goto(`${core.url}/chat/video`);
  await expect(page.getByText("Не сделано, хотя агент пробовал 2 раза: gh pr create --draft --fill. Границы велят остановиться раньше.")).toBeVisible();
  await expect(modeButton(page)).toHaveAccessibleName("Режим: Без вопросов, до коммита");
  core.failures.push({ request: "POST /api/refusals", how: "refuse", problem: "Диск полон." });
  await allow(page, "gh pr create --draft --fill").click();
  await here(page).click();
  await expect(page.getByRole("alert")).toHaveText("Разрешить не получилось. Диск полон.");
  await allow(page, "gh pr create --draft --fill").click();
  await here(page).click();
  await expect(modeButton(page)).toHaveAccessibleName("Режим: Без вопросов, до черновика PR");
  await expect(messages(page).filter({ hasText: "Разрешаю" })).toHaveCount(0);
  expect(core.state.bounds).toMatchObject({ everywhere: { finish: "commit" }, chats: { video: { finish: "draft" } } });
  await openBounds(page);
  await expect(line(page, "Черновик пул-реквеста")).toBeChecked();
});

test("a mode that asks says why it asks, and what it does up to there", async ({ page, core }) => {
  const actor = core.actor("video");
  core.setMember(actor.id, { mode: "auto", state: "working" });
  core.fences.keep("everywhere", "", { finish: "branch" });
  actor.ask({ tool: "Команда", title: "git push origin main", detail: "git push origin main", beyond: ["push_main"] });
  await page.goto(`${core.url}/chat/video`);
  await expect(asked(page)).toContainText("Границы запрещают трогать main.");
  await expect(modeButton(page)).toHaveAccessibleName("Режим: Решает сам, до ветки на GitHub");
  await modeButton(page).click();
  await expect(page.getByRole("menuitemradio", { name: "Решает сам" })).toContainText("Спросит перед каждым шагом за границы.");
});
