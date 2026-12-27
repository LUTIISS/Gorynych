import type { Page } from "@playwright/test";
import { AT_HOME } from "../mock/core.ts";
import { letIn, test } from "./face-steps.ts";
import { expect } from "./setup.ts";

// The way for a phone in the network at home, without Tailscale. What the door itself does is in helpers/tunnel/near and apps/server/tests/near.rs.

const block = (page: Page) => page.getByRole("region", { name: /В домашней сети/ });

test("at home a phone needs no account: the door is opened with one press, and two steps say what to do with the phone", async ({ page, core }) => {
  core.app = { atLogin: true };
  core.state.settings.knowsPhones = true;
  await page.goto(`${core.url}/settings/devices`);
  await expect(block(page)).toContainText("Дома можно и без Tailscale");
  await expect(block(page)).toContainText("три шага в его настройках");
  await block(page).getByRole("button", { name: "Включить" }).click();
  await expect(block(page)).toContainText("Открыто");
  await expect(block(page)).toContainText(AT_HOME.address);
  await expect(block(page)).toContainText("Отпечаток сертификата начинается с 4F7A 21BC");

  await block(page).getByRole("button", { name: "Отправить по AirDrop" }).click();
  await expect.poll(() => core.sent("POST /api/near/airdrop")).toHaveLength(1);
  await block(page).getByRole("button", { name: "Показать код для камеры" }).click();
  await expect(block(page).getByRole("img", { name: "QR-код страницы с тремя шагами" })).toBeVisible();
  await expect(block(page)).toContainText(AT_HOME.steps);

  // The code for the camera leads to the address at home, though there is one outside as well.
  await block(page).getByRole("button", { name: "Показать ссылку" }).click();
  const dialog = page.getByRole("dialog", { name: "Подключить устройство" });
  await dialog.getByRole("button", { name: "Подключить телефон дома" }).click();
  await expect(dialog).toContainText("который уже узнаёт этот Mac");
  await expect(dialog.getByText(`${AT_HOME.address}/connect#`)).toBeVisible();
});

test("in another network the door is closed, and it says how to open it there", async ({ page, core }) => {
  core.near = { near: "elsewhere" };
  await page.goto(`${core.url}/settings/devices`);
  await expect(block(page)).toContainText("Mac сейчас в другой сети");
  await expect(block(page)).not.toContainText("local");
  await block(page).getByRole("button", { name: "Здесь тоже дом" }).click();
  await expect(block(page)).toContainText(AT_HOME.address);
  core.setNear({ near: "offline" });
  await expect(block(page)).toContainText("Mac сейчас не в сети");
  core.setNear({ near: "broken", problem: "listen tcp4: address already in use" });
  await expect(block(page)).toContainText("Дверь не открылась, пробую снова сам.");
  await expect(block(page)).toContainText("Причина: listen tcp4: address already in use");
});

test("without a way outside the link is for a phone at home, and a new certificate is made only after a question", async ({ page, core }) => {
  core.outside = { step: "off" };
  core.near = AT_HOME;
  core.state.settings.knowsPhones = true;
  await page.goto(`${core.url}/settings/devices`);
  await page.getByRole("button", { name: "Подключить устройство" }).click();
  const dialog = page.getByRole("dialog", { name: "Подключить устройство" });
  await expect(dialog.getByText(`${AT_HOME.address}/connect#`)).toBeVisible();
  await page.keyboard.press("Escape");
  await block(page).getByRole("button", { name: "Ещё: домашняя сеть" }).click();
  await page.getByRole("menuitem", { name: "Забыть и начать заново" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Каждому придётся пройти три шага ещё раз.");
  await page.getByRole("alertdialog").getByRole("button", { name: "Забыть" }).click();
  await expect(block(page)).toContainText("Дома можно и без Tailscale");
  expect(core.sent("DELETE /api/near")).toHaveLength(1);
});

test("a phone only sees how it is, and hears nothing of it as long as it is off", async ({ page, context, core, phone }) => {
  await letIn(context, core, phone);
  await page.goto(`${core.phoneUrl}/settings/devices`);
  await expect(page.getByRole("heading", { name: "Доступ снаружи" })).toBeVisible();
  await expect(page.getByText("В домашней сети")).toHaveCount(0);
  core.setNear(AT_HOME);
  await expect(page.getByRole("region", { name: "В домашней сети" })).toContainText("Включается и выключается только на самом Mac.");
  await expect(page.getByRole("button", { name: "Отправить по AirDrop" })).toHaveCount(0);
});
