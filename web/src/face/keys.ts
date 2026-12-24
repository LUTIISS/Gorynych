import type { Face, FaceQuestion, KeyQuestion, NewKey } from "@/api/types";
import { toBytes, toText } from "@/lib/bytes";
import { text } from "@/text";

/** More than a person needs. A question lives for three minutes, and a part of them may have passed before it is asked. */
export const LONGEST = 110_000;

/** Makes a key for the Mac. The secret half stays with the device, which uses it only after it has recognized the person. */
export async function makeKey({ challenge, host, user }: KeyQuestion, name: string, signal: AbortSignal): Promise<NewKey> {
  const key = await navigator.credentials.create({
    signal,
    publicKey: {
      challenge: toBytes(challenge),
      rp: { id: host, name: text.app.name },
      user: { id: toBytes(user), name, displayName: name },
      // ES256, the only kind that the Mac reads.
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      // The device finds it later without a name, also for the page on the Home Screen, and never uses it without the person.
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      attestation: "none",
      timeout: LONGEST,
    },
  });
  const made = (key as PublicKeyCredential).response as AuthenticatorAttestationResponse;
  return { client: toText(made.clientDataJSON), attestation: toText(made.attestationObject) };
}

/** No list of keys: the Mac does not know which device is asking, and the device knows its own. */
export async function signWithKey({ challenge, host }: FaceQuestion, signal: AbortSignal): Promise<Omit<Face, "name">> {
  const key = await navigator.credentials.get({
    signal,
    publicKey: { challenge: toBytes(challenge), rpId: host, userVerification: "required", timeout: LONGEST },
  });
  const { rawId, response } = key as PublicKeyCredential;
  const shown = response as AuthenticatorAssertionResponse;
  return {
    id: toText(rawId),
    client: toText(shown.clientDataJSON),
    data: toText(shown.authenticatorData),
    signature: toText(shown.signature),
  };
}

/** The browsers inside other apps often know nothing about keys. */
export const knowsKeys = () => typeof PublicKeyCredential === "function";

/** Whether this device has a way to recognize the person: a face, a finger or a code. */
export const canRecognize = () => PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();

interface WithSignals {
  signalUnknownCredential?(key: { rpId: string; credentialId: string }): Promise<void>;
}

/** Tells the device that a key opens nothing any more, so that it stops offering it next to the good one. */
export async function forgetKey(host: string, id: string) {
  await (PublicKeyCredential as WithSignals).signalUnknownCredential?.({ rpId: host, credentialId: id }).catch(() => {});
}
