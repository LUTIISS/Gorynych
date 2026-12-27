import type { EventBody } from "@/api/types";

/** How the core tells an agent that something is allowed after all (`let_through` in crates/core/src/bounds.rs), in both languages. */
const BEGINNINGS = [
  "Разрешаю в этом чате: «",
  "Разрешаю один раз: «",
  "Go ahead, in this chat from now on: “",
  "Go ahead, just this once: “",
];

/**
 * A press on "allow" reaches the agent as a message, in the middle of its answer. Nobody has written it, and the line about what was
 * refused says already that it is allowed. As a message it would stand between the answers and cut the one that goes on in two.
 */
export const isPermission = (body: EventBody): boolean =>
  body.kind === "user" && body.to.length === 1 && BEGINNINGS.some((beginning) => body.text.startsWith(beginning)) && /[»”]$/.test(body.text);
