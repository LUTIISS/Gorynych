import type { Chat, Live } from "@/api/types";
import { isAtWork } from "@/lib/chats";
import { shortName } from "@/lib/names";
import { withoutSigns } from "@/lib/words";

/**
 * What goes on in a chat at this moment, in one line: the command that runs, or the line that is being written. Its
 * beginning is what is seen, so it stands still while the rest of the line is written.
 */
export function lineOf({ members }: Chat, live: Readonly<Record<string, Live>>): string | undefined {
  for (const member of members.filter(isAtWork)) {
    const now = live[member.id];
    const said = now?.tool?.title ?? now?.text.split("\n").findLast((line) => line.trim() !== "");
    if (!said) continue;
    const line = withoutSigns(said.trim(), []).text;
    return members.length > 1 ? `${shortName(member, members)}: ${line}` : line;
  }
  return undefined;
}
