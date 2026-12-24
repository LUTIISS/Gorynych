import { createHash, generateKeyPairSync, type KeyObject, randomBytes, sign } from "node:crypto";

export interface Asked {
  kind: "create" | "get";
  origin: string;
  host: string;
  challenge: string;
  /** Only for a new key: what the person will read next to it. */
  name?: string;
  /** What the page wants. Anything looser would let in somebody who has not been looked at. */
  wants: unknown;
  /** The page asks in the moment of a touch. */
  touched: boolean;
}

export type Shown = { id: string; client: string; data?: string; signature?: string; attestation?: string } | { error: string };

interface Key {
  id: Buffer;
  host: string;
  secret: KeyObject;
}

/** What the person does when the system asks: the name of a DOMException is a way to say no. */
export type Mood = "agrees" | "NotAllowedError" | "NotSupportedError";

/**
 * The part of a phone that keeps keys and looks at the person. It lives outside of the page, as the real one does, so
 * the keys are there for every page of the same address, whatever cookies it has. Its signatures are real ones.
 */
export class Authenticator {
  readonly asked: Asked[] = [];
  readonly keys: Key[] = [];
  /** Keys that the page has called useless. A real phone stops offering them. */
  readonly forgotten: { rpId: string; credentialId: string }[] = [];
  mood: Mood = "agrees";
  /** A face or a code is set up on this phone. */
  isSetUp = true;
  /** The person thinks until this is over. */
  waits: Promise<unknown> = Promise.resolve();

  async ask(asked: Asked): Promise<Shown> {
    this.asked.push(asked);
    await this.waits;
    if (this.mood !== "agrees") return { error: this.mood };
    const kind = asked.kind === "create" ? "webauthn.create" : "webauthn.get";
    const client = Buffer.from(
      JSON.stringify({ type: kind, challenge: asked.challenge, origin: asked.origin, crossOrigin: false }),
    );
    return asked.kind === "create" ? this.make(asked, client) : this.use(asked, client);
  }

  /** One more key for this address. The open half is for the Mac. */
  add(host: string): { id: Buffer; open: KeyObject } {
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const id = randomBytes(20);
    this.keys.push({ id, host, secret: privateKey });
    return { id, open: publicKey };
  }

  private make({ host }: Asked, client: Buffer): Shown {
    const { id, open } = this.add(host);
    const { x, y } = open.export({ format: "jwk" }) as { x: string; y: string };
    const length = Buffer.from([id.length >> 8, id.length & 0xff]);
    // ES256 in the way COSE writes a key: kind, use, curve, and the two numbers of the point.
    const cose = Buffer.concat([
      Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
      Buffer.from(x, "base64url"),
      Buffer.from([0x22, 0x58, 0x20]),
      Buffer.from(y, "base64url"),
    ]);
    const data = Buffer.concat([this.data(host, 0b1000101), Buffer.alloc(16), length, id, cose]);
    const attestation = Buffer.concat([
      Buffer.from([0xa3]),
      ...[text("fmt"), text("none"), text("attStmt"), Buffer.from([0xa0]), text("authData")],
      Buffer.from([0x58, data.length]),
      data,
    ]);
    return { id: plain(id), client: plain(client), attestation: plain(attestation) };
  }

  private use({ host }: Asked, client: Buffer): Shown {
    // The newest first, as the system offers them.
    const key = this.keys.findLast((one) => one.host === host);
    if (!key) return { error: "NotAllowedError" };
    const data = this.data(host, 0b101);
    const signature = sign("sha256", Buffer.concat([data, sha256(client)]), key.secret);
    return { id: plain(key.id), client: plain(client), data: plain(data), signature: plain(signature) };
  }

  /** Whose key it is, what was looked at, and a count that Apple leaves at zero. */
  private data(host: string, flags: number): Buffer {
    return Buffer.concat([sha256(Buffer.from(host)), Buffer.from([flags]), Buffer.alloc(4)]);
  }
}

const sha256 = (what: Buffer) => createHash("sha256").update(what).digest();
const plain = (bytes: Buffer) => bytes.toString("base64");
/** A short text in CBOR. */
const text = (words: string) => Buffer.concat([Buffer.from([0x60 + words.length]), Buffer.from(words)]);
