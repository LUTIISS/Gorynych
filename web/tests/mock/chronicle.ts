import type { Chronicle } from "../../src/api/types.ts";

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** As crates/core/src/chronicle.rs would tell it of the pretended chats. */
export const someChronicle = (): Chronicle => ({
  done: [
    { id: "bun", at: ago(0), chatId: "safari", who: ["claude", "codex", "antigravity"] },
    { id: "fish", at: ago(3), chatId: "order" },
    { id: "check", at: ago(9), chatId: "thrown", who: ["codex", "claude"] },
  ],
  near: [{ id: "thirty", have: 21, of: 33 }],
});
