import { Problem } from "@/api/request";
import { LONGEST } from "@/face/keys";
import type { Kind } from "@/lib/device";
import { text } from "@/text";

/** The key was good once, and the Mac does not have it any more. */
export const isForgotten = (error: unknown) => error instanceof Problem && error.code === "forgotten_key";

/** Something about the bytes of a key that the Mac did not like. It is told for programmers and helps nobody here. */
const BAD_KEY = "bad_key";

/** Why the person was not recognized. `took` is how long the system has asked, `kind` whose settings are meant. */
export function whyNot(error: unknown, took: number, kind: Kind): string {
  const words = text.face.problem;
  if (error instanceof Problem) return error.code === BAD_KEY ? words.refused : error.message;
  switch (error instanceof DOMException ? error.name : undefined) {
    // One name for both, so that a page does not learn too much. The clock tells them apart.
    case "NotAllowedError":
      return took >= LONGEST - 1000 ? words.tooLong : words.calledOff;
    case "NotSupportedError":
    case "ConstraintError":
      return words.noLock[kind === "iphone" ? "iphone" : "other"];
    default:
      return words.failed;
  }
}
