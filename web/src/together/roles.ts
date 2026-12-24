import type { Mode, Role } from "@/api/types";
import type { Settings } from "@/lib/chats";

/** The part of looking at the work of the others. It is there from the beginning, under whatever name now. */
export const CHECKER = "checker";

/** With a part comes its mode, unless the person has chosen one by hand. Without a part the mode from before is back. */
export function withRole(settings: Settings, role: Role | undefined): Settings {
  const { before, ...rest } = settings;
  if (settings.byHand) return { ...rest, role: role?.id };
  const usual = before ?? settings.mode;
  return role?.mode ? { ...rest, role: role.id, mode: role.mode, before: usual } : { ...rest, role: role?.id, mode: usual };
}

export function withMode({ before: _before, ...rest }: Settings, mode: Mode): Settings {
  return { ...rest, mode, byHand: true };
}

/** The first sentence says what it is about. */
export function gistOf(words: string): string {
  const line = words.trim().split("\n", 1)[0]!;
  return line.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? line;
}
