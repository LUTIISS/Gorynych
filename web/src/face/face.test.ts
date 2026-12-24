import { describe, expect, it, vi } from "vitest";
import { Problem } from "@/api/request";
import { toBytes, toText } from "@/lib/bytes";
import { text } from "@/text";
import { LONGEST, makeKey, signWithKey } from "./keys";
import { isForgotten, whyNot } from "./reason";

const buffer = (...bytes: number[]) => new Uint8Array(bytes).buffer;

describe("bytes", () => {
  it("travel as base64url without padding, and come back the same", () => {
    const all = Uint8Array.from({ length: 256 }, (_, byte) => byte);
    for (const length of [0, 1, 2, 3, 255, 256]) {
      const some = all.slice(0, length);
      const said = toText(some.buffer);
      expect(said).toBe(Buffer.from(some).toString("base64url"));
      expect(toBytes(said)).toEqual(some);
    }
  });
});

describe("a key", () => {
  const asked = { challenge: "AAEC_-8", host: "hq.example.com", user: "ZGV2aWNl" };
  const { signal } = new AbortController();

  it("is made so that only the person can use it, and is found again without a name", async () => {
    const create = vi.fn(async (_: CredentialCreationOptions) => ({
      response: { clientDataJSON: buffer(1, 2), attestationObject: buffer(255, 254, 253) },
    }));
    vi.stubGlobal("navigator", { credentials: { create } });
    expect(await makeKey(asked, "Горыныч (iPhone)", signal)).toEqual({ client: "AQI", attestation: "__79" });
    const { publicKey } = create.mock.calls[0]![0];
    expect(publicKey).toMatchObject({
      rp: { id: "hq.example.com", name: "Горыныч" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      attestation: "none",
    });
    expect(toText(publicKey!.challenge as ArrayBuffer)).toBe(asked.challenge);
    expect(new TextDecoder().decode(publicKey!.user.id as ArrayBuffer)).toBe("device");
    vi.unstubAllGlobals();
  });

  it("signs a question, and nothing is told about which key it should be", async () => {
    const get = vi.fn(async (_: CredentialRequestOptions) => ({
      rawId: buffer(9),
      response: { clientDataJSON: buffer(1), authenticatorData: buffer(2), signature: buffer(3) },
    }));
    vi.stubGlobal("navigator", { credentials: { get } });
    const shown = await signWithKey(asked, signal);
    expect(shown).toEqual({ id: "CQ", client: "AQ", data: "Ag", signature: "Aw" });
    const { publicKey } = get.mock.calls[0]![0];
    expect(publicKey).toMatchObject({ rpId: "hq.example.com", userVerification: "required" });
    expect(publicKey).not.toHaveProperty("allowCredentials");
    vi.unstubAllGlobals();
  });
});

describe("why it came to nothing", () => {
  const words = text.face.problem;
  const no = (name: string, took = 1000) => whyNot(new DOMException("", name), took, "iphone");

  it("tells a person who called it off from one who took too long, though the browser gives both the same name", () => {
    expect(no("NotAllowedError")).toBe(words.calledOff);
    expect(no("NotAllowedError", LONGEST)).toBe(words.tooLong);
  });

  it("names what has to be set up on this very device", () => {
    expect(no("NotSupportedError")).toBe(words.noLock.iphone);
    expect(whyNot(new DOMException("", "ConstraintError"), 0, "other")).toBe(words.noLock.other);
  });

  it("repeats what the Mac says to a person, and not what it says to a programmer", () => {
    const forgotten = new Problem("forgotten_key", "Этот ключ больше не подходит. Подключи устройство новой ссылкой");
    expect(whyNot(forgotten, 0, "iphone")).toBe(forgotten.message);
    expect(isForgotten(forgotten)).toBe(true);
    // In English both look alike, so it is told by the code.
    const old = new Problem("refused", "That check has expired. Try again");
    expect(whyNot(old, 0, "iphone")).toBe(old.message);
    const inner = new Problem("bad_key", "the signature does not match");
    expect(whyNot(inner, 0, "iphone")).toBe(words.refused);
    expect(isForgotten(inner)).toBe(false);
  });

  it("has words for everything else, too", () => {
    expect(whyNot(new TypeError("null is not an object"), 0, "iphone")).toBe(words.failed);
  });
});
