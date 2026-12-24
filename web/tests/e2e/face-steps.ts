import type { BrowserContext, Page } from "@playwright/test";
import { type Asked, Authenticator, type Shown } from "../mock/authenticator.ts";
import type { MockCore } from "../mock/core.ts";
import { OUTSIDE } from "../mock/guard.ts";
import { word } from "../mock/language.ts";
import { test as base } from "./setup.ts";

interface Pretended {
  pretendKeys(asked: Asked): Promise<Shown>;
  pretendSetUp(): Promise<boolean>;
  pretendForget(key: Authenticator["forgotten"][number]): Promise<void>;
}

/** For tests from outside: the page is at `core.phoneUrl`, and the browser has a phone around it that keeps keys. */
export const test = base.extend<{ phone: Authenticator }>({
  phone: async ({ context }, use) => {
    await use(await pretendPhone(context));
  },
});

/**
 * Gives every page of this browser a phone that keeps keys. The real Face ID of this Mac is never asked. As in Safari a
 * page may ask only in the moment of a touch, and without one a single time, until it was successful.
 */
export async function pretendPhone(context: BrowserContext): Promise<Authenticator> {
  const phone = new Authenticator();
  await context.exposeBinding("pretendKeys", (_, asked: Asked) => phone.ask(asked));
  await context.exposeBinding("pretendSetUp", () => phone.isSetUp);
  await context.exposeBinding("pretendForget", (_, key: Authenticator["forgotten"][number]) => void phone.forgotten.push(key));
  await context.addInitScript(() => {
    const phone = window as unknown as Pretended;
    const bytes = (said: string) => Uint8Array.from(atob(said), (letter) => letter.charCodeAt(0)).buffer;
    const text = (said: BufferSource) =>
      btoa(String.fromCharCode(...new Uint8Array(ArrayBuffer.isView(said) ? said.buffer : said)))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");
    let free = true;

    type Options = CredentialCreationOptions | CredentialRequestOptions;
    async function ask(kind: "create" | "get", { publicKey, signal }: Options = {}) {
      const asked = publicKey as PublicKeyCredentialCreationOptions & PublicKeyCredentialRequestOptions;
      const touched = navigator.userActivation.isActive;
      if (!touched && (kind === "create" || !free)) throw new DOMException("no touch", "NotAllowedError");
      if (!touched) free = false;
      const called = new Promise<never>((_, no) => signal?.addEventListener("abort", () => no(signal.reason)));
      const { challenge, rp, rpId, user, ...wants } = asked;
      const said = await Promise.race([
        phone.pretendKeys({
          kind,
          origin: location.origin,
          host: rp?.id ?? rpId ?? "",
          challenge: text(challenge),
          name: user?.name,
          wants,
          touched,
        }),
        called,
      ]);
      if ("error" in said) throw new DOMException("", said.error);
      free = true;
      const { id, client, data = "", signature = "", attestation = "" } = said;
      return {
        type: "public-key",
        id: text(bytes(id)),
        rawId: bytes(id),
        response: {
          clientDataJSON: bytes(client),
          authenticatorData: bytes(data),
          signature: bytes(signature),
          attestationObject: bytes(attestation),
        },
      } as unknown as Credential;
    }

    const has = window as unknown as { PublicKeyCredential?: unknown; CredentialsContainer?: unknown };
    // WebKit knows no keys at all on Linux. Whatever is asked for them is answered by us anyway.
    if (!has.CredentialsContainer) {
      class Keys {}
      const keys = new Keys();
      has.CredentialsContainer = Keys;
      Object.defineProperty(Navigator.prototype, "credentials", { get: () => keys });
    }
    // On the prototype: WebKit may forget what is put on the object itself.
    CredentialsContainer.prototype.create = (options) => ask("create", options);
    CredentialsContainer.prototype.get = (options) => ask("get", options);
    has.PublicKeyCredential = class {
      static isUserVerifyingPlatformAuthenticatorAvailable = () => phone.pretendSetUp();
      static signalUnknownCredential = (key: Authenticator["forgotten"][number]) => phone.pretendForget(key);
    };
  });
  return phone;
}

/** The page has been put on the Home Screen: it has the whole screen, and none of the cookies of Safari. */
export async function install(page: Page) {
  await page.context().clearCookies();
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "standalone", { get: () => true }));
}

/** A phone that is connected already and has shown its face a moment ago. */
export async function letIn(context: BrowserContext, core: MockCore, phone: Authenticator) {
  const { id, open } = phone.add(OUTSIDE);
  const name = id.toString("base64url");
  core.guard.keys.set(name, open);
  await context.addCookies([core.phoneCookie("iphone", name)]);
}

/** The phone lies in a pocket for so many minutes: iOS lets the page do nothing, and then it goes on. */
export async function putAside(page: Page, core: MockCore, minutes: number) {
  await turn(page, "hidden");
  core.pass(minutes);
  await page.clock.fastForward(minutes * 60_000);
  await turn(page, "visible");
}

export const turn = (page: Page, state: DocumentVisibilityState) =>
  page.evaluate((state) => {
    Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: () => state });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

export const confirm = (page: Page) => page.getByRole("button", { name: word(/^Подтвердить/, /^Confirm/) });
