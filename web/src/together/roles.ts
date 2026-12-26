import type { Mode, Role } from "@/api/types";
import type { Settings } from "@/lib/chats";

/** The part of looking at the work of the others. It is there from the beginning, under whatever name now. */
export const CHECKER = "checker";

/**
 * Three of the parts that everybody begins with let agents decide by themselves (crates/core/src/roles.rs), and nobody has chosen that. It is
 * there so that whoever is asked about everything gets a builder who builds. A mode that the person has given to a part holds always.
 */
const FIRST = ["maker", CHECKER, "designer"];
const isNobodysChoice = ({ id, mode }: Role) => mode === "auto" && FIRST.includes(id);

/**
 * With a part comes its mode, unless the person has chosen one by hand. Without a part the mode from before is back. Whoever lets agents go
 * further than a part does by itself has said so for every chat, and no part takes it back.
 */
export function withRole(settings: Settings, role: Role | undefined): Settings {
  const { before, ...rest } = settings;
  if (settings.byHand) return { ...rest, role: role?.id };
  const usual = before ?? settings.mode;
  if (!role?.mode || (usual === "full" && isNobodysChoice(role))) return { ...rest, role: role?.id, mode: usual };
  return { ...rest, role: role.id, mode: role.mode, before: usual };
}

export function withMode({ before: _before, ...rest }: Settings, mode: Mode): Settings {
  return { ...rest, mode, byHand: true };
}

/** The first sentence says what it is about. */
export function gistOf(words: string): string {
  const line = words.trim().split("\n", 1)[0]!;
  return line.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? line;
}
