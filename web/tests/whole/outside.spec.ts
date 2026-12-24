import type { Browser, Page } from "@playwright/test";
import { type Desk, expect, test } from "./desk.ts";

const HEADERS = { "x-fugue": "1" };

/** Opens the way on the Mac and gives a link for a phone. */
async function linkForPhone(page: Page, desk: Desk): Promise<string> {
  await page.goto(desk.link());
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(page).toHaveURL(`${desk.url}/`);
  const opened = await page.request.post(`${desk.url}/api/outside`, { data: { on: true }, headers: HEADERS });
  expect(opened.ok()).toBe(true);
  const step = async () => ((await (await page.request.get(`${desk.url}/api/outside`)).json()) as { step: string }).step;
  await expect.poll(step).toBe("open");
  const link = await page.request.post(`${desk.url}/api/devices/link`, { headers: HEADERS });
  return ((await link.json()) as { url: string }).url;
}

/** A phone far away, with a face that is always recognized. */
async function phone(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: "ru-RU" });
  const page = await context.newPage();
  const tools = await context.newCDPSession(page);
  await tools.send("WebAuthn.enable");
  await tools.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return page;
}

test("a phone comes in with the link and its face, with keys that a real browser has made", async ({
  page,
  desk,
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "only Chrome can pretend to have a face");
  const link = await linkForPhone(page, desk);
  const far = await phone(browser);
  await far.goto(link.split("/connect")[0]!);
  // The page does not have these steps yet, so they are taken by hand here.
  const said = await far.evaluate(async (code) => {
    const bytes = (text: string) =>
      Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0));
    const text = (buffer: ArrayBuffer) =>
      btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    const ask = async (path: string, body?: unknown) => {
      const method = body === undefined ? "GET" : "POST";
      const headers = { "X-Fugue": "1", "Content-Type": "application/json" };
      const answer = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return [answer.status, await answer.json()] as const;
    };
    const steps: unknown[] = [];
    steps.push((await ask("/api/hello"))[1].needs);
    steps.push((await ask("/api/pair", { code, name: "iPhone" }))[0]);
    steps.push((await ask("/api/hello"))[1].needs, (await ask("/api/state"))[0]);

    const [, asked] = await ask("/api/face/new", {});
    const key = (await navigator.credentials.create({
      publicKey: {
        challenge: bytes(asked.challenge),
        rp: { id: asked.host, name: "Fugue" },
        user: { id: bytes(asked.user), name: "Fugue", displayName: "Fugue" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        attestation: "none",
      },
    })) as PublicKeyCredential;
    const made = key.response as AuthenticatorAttestationResponse;
    const kept = { client: text(made.clientDataJSON), attestation: text(made.attestationObject) };
    steps.push((await ask("/api/face/new/done", kept))[0], (await ask("/api/state"))[0]);

    const show = async () => {
      const [, question] = await ask("/api/face", {});
      const shown = (await navigator.credentials.get({
        publicKey: { challenge: bytes(question.challenge), rpId: question.host, userVerification: "required" },
      })) as PublicKeyCredential;
      const face = shown.response as AuthenticatorAssertionResponse;
      return ask("/api/face/done", {
        id: shown.id,
        client: text(face.clientDataJSON),
        data: text(face.authenticatorData),
        signature: text(face.signature),
        name: "iPhone",
      });
    };
    steps.push((await show())[0], (await ask("/api/state"))[0]);
    return steps;
  }, link.split("#")[1]!);
  expect(said).toEqual(["link_or_face", 200, "make_key", 401, 200, 200, 200, 200]);
  // The link was good for one device.
  const again = await far.request.post(`${link.split("/connect")[0]}/api/pair`, {
    data: { code: link.split("#")[1], name: "Чужой" },
    headers: HEADERS,
  });
  expect(again.status()).toBe(410);
  const devices = (await (await page.request.get(`${desk.url}/api/devices`)).json()) as { name: string }[];
  expect(devices.map(({ name }) => name)).toContain("iPhone");
  await far.context().close();
});

test("strangers outside get the page and nothing else", async ({ page, desk, browser }) => {
  const link = await linkForPhone(page, desk);
  const address = link.split("/connect")[0]!;
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  for (const path of ["/api/state", "/api/stream", "/api/folders", "/api/devices", "/api/outside", "/api/app"]) {
    expect((await context.request.get(address + path)).status(), path).toBe(401);
  }
  // Under the name of this Mac the door outside does not open either.
  const other = await context.request.get(`${address}/api/hello`, { headers: { host: "fugue.localhost:8800" } });
  expect(other.status()).toBe(421);
  await context.close();
});
