import { Problem } from "@/api/request";
import { text } from "@/text";

export interface Where {
  /** A window of the app on the Mac. */
  app: boolean;
  /** A browser on a Mac, where macOS has a word in it too. */
  mac: boolean;
}

/** Why there is no recording or no text, and what to do about it. */
export function reasonOf(error: unknown, { app, mac }: Where): string {
  // The Mac has said it in words already.
  if (error instanceof Problem) return error.message;
  const words = text.voice.problem;
  switch (error instanceof DOMException ? error.name : undefined) {
    case "NotAllowedError":
    case "SecurityError":
      return app ? words.notAllowedInApp : mac ? words.notAllowedOnMac : words.notAllowed;
    case "NotFoundError":
      return words.notFound;
    case "NotReadableError":
      return words.notReadable;
    default:
      return words.notStarted;
  }
}
