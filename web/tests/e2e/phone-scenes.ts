import type { BrowserContext, Page } from "@playwright/test";
import type { Outside } from "../../src/api/types.ts";
import type { Authenticator } from "../mock/authenticator.ts";
import type { MockCore } from "../mock/core.ts";
import { confirm, install, letIn } from "./face-steps.ts";
import { type News, pretendNews } from "./news-steps.ts";
import { expect } from "./setup.ts";

interface Stage {
  page: Page;
  context: BrowserContext;
  core: MockCore;
  phone: Authenticator;
}

export interface PhoneScene {
  name: string;
  /** Only Safari on an iPhone or an iPad gets there. */
  onlyTouch?: boolean;
  go(stage: Stage): Promise<void>;
}

const CODE = "a1b2c3d4e5f6a7b8";
const ADDRESS = "https://gorynych.tail1a2b3c.ts.net";
const heading = (page: Page, name: string) => page.getByRole("heading", { name });

async function pair({ page, core }: Stage) {
  core.codes.add(CODE);
  await page.goto(`${core.phoneUrl}/connect#${CODE}`);
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(heading(page, "Осталось подтвердить, что это ты")).toBeVisible();
}

/** Connected, and nobody has looked at it for an hour. */
async function locked({ page, context, core, phone }: Stage) {
  phone.mood = "NotAllowedError";
  await letIn(context, core, phone);
  core.pass(70);
  await page.goto(`${core.phoneUrl}/chat/safari`);
  await expect(page.getByRole("dialog", { name: "Это ты?" })).toBeVisible();
}

async function asApp({ page, context, core, phone }: Stage, path: string, news: Partial<News> = {}) {
  await install(page);
  await letIn(context, core, phone);
  await pretendNews(page, news);
  await page.goto(core.phoneUrl + path);
}

const way = (name: string, outside: Outside, act?: (stage: Stage) => Promise<unknown>): PhoneScene => ({
  name: `outside-${name}`,
  async go(stage) {
    stage.core.outside = outside;
    await stage.page.goto(`${stage.core.url}/devices`);
    await expect(stage.page.getByRole("region", { name: /Доступ снаружи/ })).toBeVisible();
    await act?.(stage);
  },
});

const link = (name: string, outside: Outside, act: (stage: Stage) => Promise<unknown>): PhoneScene => ({
  name: `link-${name}`,
  async go(stage) {
    stage.core.outside = outside;
    await stage.page.goto(`${stage.core.url}/devices?open=device-link`);
    await act(stage);
  },
});

/** Every state of the way from outside, on the Mac and on the phone. */
export const phoneScenes: PhoneScene[] = [
  way("off", { step: "off" }, ({ page }) => page.getByText("Как это устроено").click()),
  way("starting", { step: "starting" }),
  way("sign-in", { step: "sign_in", url: "https://login.tailscale.com/a/1a2b" }),
  way("allow", { step: "allow", url: "https://login.tailscale.com/f/funnel" }),
  way("approve", { step: "approve", url: "https://login.tailscale.com/admin/machines" }),
  way("opening", { step: "opening", address: ADDRESS }),
  way("opening-name", { step: "opening", address: ADDRESS, why: "name", problem: "no such host" }),
  way("opening-relay", { step: "opening", address: ADDRESS, why: "relay", problem: "Tailscale could not connect to the 'Helsinki' relay server." }),
  way("opening-certificate", { step: "opening", address: ADDRESS, why: "certificate", problem: "429 urn:ietf:params:acme:error:rateLimited" }),
  way("open", { step: "open", address: ADDRESS }),
  way("broken", { step: "broken", problem: 'Get "http://local-tailscaled.sock/localapi/v0/status": context deadline exceeded' }),
  link("phone", { step: "open", address: ADDRESS }, ({ page }) => expect(page.getByRole("img", { name: /QR-код/ })).toBeVisible()),
  link("here", { step: "open", address: ADDRESS }, async ({ page }) => {
    await page.getByRole("button", { name: "Подключить браузер на этом Mac" }).click();
    await expect(page.getByText("Открой эту ссылку в нужном браузере")).toBeVisible();
  }),
  link("first", { step: "off" }, ({ page }) => expect(page.getByText("Телефону нужен доступ снаружи")).toBeVisible()),
  link("not-yet", { step: "allow", url: "https://login.tailscale.com/f/funnel" }, ({ page }) =>
    expect(page.getByText("Доступ снаружи ещё готовится")).toBeVisible(),
  ),
  {
    name: "in-name",
    async go({ page, core }) {
      core.codes.add(CODE);
      await page.goto(`${core.phoneUrl}/connect#${CODE}`);
      await expect(page.getByLabel("Название")).toBeVisible();
    },
  },
  { name: "in-key", go: pair },
  {
    name: "in-key-without-a-code",
    async go(stage) {
      stage.phone.isSetUp = false;
      stage.phone.mood = "NotAllowedError";
      await pair(stage);
      await confirm(stage.page).click();
      await expect(stage.page.getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "in-home-screen",
    onlyTouch: true,
    async go(stage) {
      await pair(stage);
      await confirm(stage.page).click();
      await expect(heading(stage.page, "Поставь Горыныча")).toBeVisible();
    },
  },
  {
    name: "in-other-browser",
    async go({ page, core }) {
      await page.addInitScript(() => Reflect.deleteProperty(window, "PublicKeyCredential"));
      await page.goto(`${core.phoneUrl}/connect#${CODE}`);
      await expect(page.getByRole("heading", { name: /^Открой эту ссылку/ })).toBeVisible();
    },
  },
  {
    name: "stranger-outside",
    async go({ page, core }) {
      await page.goto(`${core.phoneUrl}/`);
      await expect(heading(page, "Это устройство не подключено")).toBeVisible();
    },
  },
  {
    name: "stranger-installed",
    async go({ page, core }) {
      await install(page);
      await page.goto(`${core.phoneUrl}/`);
      await expect(heading(page, "Это ты?")).toBeVisible();
    },
  },
  { name: "locked", go: locked },
  {
    name: "locked-called-off",
    async go(stage) {
      await locked(stage);
      await confirm(stage.page).click();
      await expect(stage.page.getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "confirm-again",
    async go({ page, context, core, phone }) {
      await letIn(context, core, phone);
      await page.goto(`${core.phoneUrl}/devices`);
      await expect(page.getByText("iPad на кухне")).toBeVisible();
      core.pass(6);
      phone.mood = "NotAllowedError";
      await page.getByRole("button", { name: "Подключить устройство" }).click();
      await expect(page.getByRole("dialog", { name: "Подтверди, что это ты" })).toBeVisible();
      await confirm(page).click();
      await expect(page.getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "devices-outside",
    async go({ page, context, core, phone }) {
      core.outside = { step: "open", address: ADDRESS };
      await letIn(context, core, phone);
      await page.goto(`${core.phoneUrl}/devices`);
      await expect(page.getByText("iPad на кухне")).toBeVisible();
    },
  },
  {
    name: "news-offer",
    async go(stage) {
      await asApp(stage, "/chats");
      await expect(stage.page.getByText("Присылать сюда, когда агент закончил или спрашивает?")).toBeVisible();
    },
  },
  {
    name: "news-on",
    async go(stage) {
      await asApp(stage, "/settings#notices", { permission: "granted", subscribed: true });
      await expect(stage.page.getByRole("switch", { name: /^Присылать на/ })).toBeChecked();
    },
  },
  {
    name: "news-denied",
    async go(stage) {
      await asApp(stage, "/settings#notices", { permission: "denied" });
      await expect(stage.page.getByRole("switch", { name: /^Присылать на/ })).toBeDisabled();
    },
  },
  {
    name: "news-in-safari",
    onlyTouch: true,
    async go({ page, context, core, phone }) {
      await letIn(context, core, phone);
      await page.goto(`${core.phoneUrl}/settings#notices`);
      await page.getByRole("button", { name: "Как поставить на экран «Домой»" }).click();
      await expect(page.getByRole("dialog", { name: /Поставь Горыныча/ })).toBeVisible();
    },
  },
  {
    name: "asleep",
    async go({ page, context, core, phone }) {
      await letIn(context, core, phone);
      await page.goto(`${core.phoneUrl}/`);
      const isKept = () => page.evaluate(async () => (await (await caches.open("gorynych-page")).match("/")) !== undefined);
      await expect.poll(isKept).toBe(true);
      await core.stop();
      await page.goto(`${core.phoneUrl}/`);
      await expect(heading(page, "Mac спит или без сети")).toBeVisible();
    },
  },
];
