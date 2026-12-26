import { createHash, createPublicKey, type KeyObject, randomBytes, randomUUID, verify } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Device, Face, Hello, NewKey } from "../../src/api/types.ts";
import { word } from "./language.ts";
import { mayAsGuest } from "./of-a-guest.ts";
import { Refusal } from "./refusal.ts";

/** The name under which the mock is the public address. Any other name is the Mac itself. */
export const OUTSIDE = "phone.localhost";

const COOKIE = "gorynych";
const MINUTE = 60_000;
const OLD = () => word("Проверка устарела. Попробуй ещё раз", "That check has expired. Try again");

type Pass = "yes" | "stranger" | "make_key" | "show_face" | "guest";

interface Presence {
  passkey?: string;
  born: number;
  /** When the face was last shown, and when anything was last asked. */
  proven: number;
  used: number;
}

export interface Visit {
  outside: boolean;
  /** Missing for somebody whom the Mac does not know. */
  device: string | undefined;
  /** `https://...` of the page, as the browser writes it into what is signed. */
  origin: string;
  token: string | undefined;
}

/** Who may come in, decided as in apps/server/src/guard.rs and face.rs. Signatures are checked for real. */
export class Guard {
  /** By the id of the key. */
  readonly keys = new Map<string, KeyObject>();
  readonly presence = new Map<string, Presence>();
  private readonly tokens = new Map<string, string>();
  private readonly dead = new Set<string>();
  private readonly questions = new Map<string, number>();
  private readonly devices: () => Device[];
  /** Somebody at a computer of somebody else, by his cookie. */
  private readonly guest: (token: string | undefined) => { id: string; since: number; ends: number; byCode: boolean } | undefined;

  constructor(devices: () => Device[], guest: Guard["guest"] = () => undefined) {
    this.devices = devices;
    this.guest = guest;
  }

  visit(request: IncomingMessage): Visit {
    const host = request.headers.host ?? "";
    const token = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(request.headers.cookie ?? "")?.[1];
    // Until a face brings another one, the cookie is the id of the device.
    const id = token === undefined || this.dead.has(token) ? undefined : (this.tokens.get(token) ?? token);
    const device = this.devices().find((one) => one.id === id)?.id ?? this.guest(token)?.id;
    return { outside: host.startsWith(OUTSIDE), device, origin: `http://${host}`, token };
  }

  of(device: string): Presence {
    const known = this.presence.get(device);
    if (known) return known;
    const fresh = { born: Date.now(), proven: 0, used: Date.now() };
    this.presence.set(device, fresh);
    return fresh;
  }

  /** `fresh`: the face must have been shown just now. */
  pass({ outside, device, token }: Visit, fresh = false): Pass {
    if (!device) return "stranger";
    if (!outside) return "yes";
    if (this.guest(token)) return fresh ? "guest" : "yes";
    const { passkey, born, proven, used } = this.of(device);
    const now = Date.now();
    if (!passkey) return now - born < 10 * MINUTE ? "make_key" : "stranger";
    const shown = now - proven;
    const good = fresh ? shown < 5 * MINUTE : shown < 24 * 60 * MINUTE && now - Math.max(used, proven) < 60 * MINUTE;
    return good ? "yes" : "show_face";
  }

  hello(visit: Visit): Hello {
    const pass = this.pass(visit);
    const guest = this.guest(visit.token);
    if (guest) {
      const takesOffUntil = guest.byCode ? new Date(guest.since + 10 * MINUTE).toISOString() : null;
      return { connected: true, needs: null, guest: { id: guest.id, endsAt: new Date(guest.ends).toISOString(), takesOffUntil } };
    }
    if (pass === "yes" || pass === "guest") return { connected: true, needs: null };
    if (pass === "stranger") return { connected: false, needs: visit.outside ? "link_or_face" : null };
    return { connected: false, needs: pass };
  }

  /** Lets in or refuses with the words of the real one. `stopsAsking`: an agent would do everything without a question from then on. */
  letIn(visit: Visit, method: string, path: string, body: unknown, stopsAsking = false): string {
    const wider =
      stopsAsking ||
      (method === "POST" && /^\/api\/(entrance\/(password|codes|answer|open)|accounts\/[^/]+\/login|tasks\/login)$/.test(path)) ||
      (method === "POST" && /^\/api\/(chats|projects)\/[^/]+\/trust$/.test(path) && (body as { allow?: boolean }).allow === true) ||
      (method === "POST" && ["/api/devices/link", "/api/projects", "/api/accounts", "/api/sessions/bring", "/api/profile/take", "/api/macs"].includes(path)) ||
      (method === "PATCH" && path === "/api/devices/link") ||
      (method === "DELETE" && path.startsWith("/api/accounts/"));
    const pass = this.pass(visit, wider || (this.guest(visit.token) !== undefined && !mayAsGuest(method, path, body)));
    if (pass === "guest") throw new Refusal(word("Гостю это нельзя. Сделай это на телефоне или на Mac", "A guest cannot do that. Do it on your phone or on the Mac"), 403, "not_for_a_guest");
    if (pass === "yes") {
      this.of(visit.device!).used = Date.now();
      return visit.device!;
    }
    if (pass === "show_face" && wider) throw new Refusal(word("Подтверди ещё раз, что это ты", "Confirm once more that it is you"), 403, "show_face");
    if (pass === "show_face") throw new Refusal(word("Подтверди, что это ты", "Confirm that it is you"), 401, "show_face");
    if (pass === "make_key") throw new Refusal(word("Осталось подтвердить, что это ты", "One thing is left: confirm that it is you"), 401, "make_key");
    throw new Refusal(word("Это устройство не подключено", "This device is not connected"), 401, "not_connected");
  }

  private ask(): string {
    const question = randomBytes(56).toString("base64url");
    this.questions.set(question, Date.now() + 3 * MINUTE);
    return question;
  }

  askForFace(visit: Visit) {
    this.onlyOutside(visit);
    return { challenge: this.ask(), host: OUTSIDE };
  }

  askForKey(visit: Visit) {
    this.onlyOutside(visit);
    if (this.pass(visit) !== "make_key") throw new Refusal(word("Сначала открой ссылку с Mac", "Open the link from the Mac first"));
    return { challenge: this.ask(), host: OUTSIDE, user: Buffer.from(visit.device!).toString("base64url") };
  }

  keepKey(visit: Visit, { client, attestation }: NewKey) {
    this.onlyOutside(visit);
    if (this.pass(visit) !== "make_key") throw new Refusal(word("Сначала открой ссылку с Mac", "Open the link from the Mac first"));
    const question = asked(bytes(client), "webauthn.create", visit.origin);
    const { id, key } = readKey(bytes(attestation));
    this.answered(question);
    this.keys.set(id, key);
    Object.assign(this.of(visit.device!), { passkey: id, proven: Date.now(), used: Date.now() });
  }

  /** Gives the new cookie, and the device that is not known yet if there is one. */
  showFace(visit: Visit, face: Face): { token: string; added?: { id: string; name: string } } {
    this.onlyOutside(visit);
    if (typeof face.name !== "string") throw new Error("a face without the name of the device");
    const client = bytes(face.client);
    const question = asked(client, "webauthn.get", visit.origin);
    const key = this.keys.get(face.id);
    if (!key) throw new Refusal(word("Этот ключ больше не подходит. Подключи устройство новой ссылкой", "This key no longer works. Connect the device with a new link"), 422, "forgotten_key");
    const data = bytes(face.data);
    checkAuthenticator(data);
    const signed = Buffer.concat([data, sha256(client)]);
    if (!verify("sha256", signed, key, bytes(face.signature))) throw new Refusal("the signature does not match");
    this.answered(question);

    const token = randomUUID();
    const isKnown = visit.device !== undefined && this.of(visit.device).passkey === face.id;
    const id = isKnown ? visit.device! : randomUUID();
    this.tokens.set(token, id);
    // A copy of the old cookie is worth nothing from now on.
    if (isKnown) this.dead.add(visit.token!);
    Object.assign(this.of(id), { passkey: face.id, proven: Date.now(), used: Date.now() });
    return { token, added: isKnown ? undefined : { id, name: face.name } };
  }

  /** All devices that go when this one does: a lost phone is lost with everything that came in with its key. */
  goneWith(id: string): string[] {
    const { passkey } = this.of(id);
    if (!passkey) return [id];
    this.keys.delete(passkey);
    return this.devices().flatMap((one) => (this.of(one.id).passkey === passkey ? [one.id] : []));
  }

  private onlyOutside({ outside }: Visit) {
    if (!outside) throw new Refusal(word("На самом Mac это не нужно", "There is no need for this on the Mac itself"));
  }

  private answered(question: string) {
    const ends = this.questions.get(question);
    this.questions.delete(question);
    if (ends === undefined || ends < Date.now()) throw new Refusal(OLD());
  }
}

const sha256 = (what: Buffer | string) => createHash("sha256").update(what).digest();

/** Anything but base64url without padding is a mistake of the page. */
function bytes(text: string): Buffer {
  if (!/^[\w-]+$/.test(text)) throw new Error(`not base64url: ${text}`);
  return Buffer.from(text, "base64url");
}

function asked(client: Buffer, kind: string, origin: string): string {
  const said = JSON.parse(client.toString("utf8"));
  if (said.type !== kind) throw new Refusal("an answer to another kind of question");
  if (said.origin !== origin) throw new Refusal("the answer is from another page");
  return said.challenge;
}

function checkAuthenticator(data: Buffer) {
  if (!data.subarray(0, 32).equals(sha256(OUTSIDE))) throw new Refusal("a key of another site");
  // The person was there, and was recognized.
  if ((data[32]! & 0b101) !== 0b101) throw new Refusal("the person was not verified");
}

/** Reads what `attestation: "none"` gives. Everything has its place there, so no reader of CBOR is needed. */
function readKey(attestation: Buffer): { id: string; key: KeyObject } {
  const name = attestation.indexOf("authData") + "authData".length;
  // The length of what follows takes one byte or two.
  const from = name + (attestation[name] === 0x58 ? 2 : 3);
  const data = attestation.subarray(from);
  checkAuthenticator(data);
  const length = data.readUInt16BE(53);
  const id = data.subarray(55, 55 + length);
  const point = data.subarray(55 + length);
  const part = (mark: number) => {
    const at = point.indexOf(Buffer.from([mark, 0x58, 0x20])) + 3;
    return point.subarray(at, at + 32).toString("base64url");
  };
  const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: part(0x21), y: part(0x22) }, format: "jwk" });
  return { id: id.toString("base64url"), key };
}
