import type { Chat } from "@/api/types";
import { Button } from "@/components/ui/button";
import { commonMode } from "@/lib/modes";
import { useOverlay } from "@/lib/overlay";
import { useInForce } from "@/state/bounds";
import { useModeOf } from "@/state/modes";
import { text } from "@/text";
import { chainOfChat, subjectOf } from "./bounds";
import { Sums } from "./sums";

/** In the settings of a chat: what holds in it, and the way to change that. */
export function BoundsOfChat({ chat }: { chat: Chat }) {
  const chain = chainOfChat(chat);
  const { finish, never, ownBranch } = useInForce(chain);
  const modes = chat.members.map(useModeOf());
  const overlay = useOverlay();
  return (
    <div className="flex flex-col items-start gap-3">
      <Sums finish={finish} never={never} ownBranch={ownBranch} mode={modes.length > 0 ? (commonMode(modes) ?? "each") : undefined} />
      <Button onClick={() => overlay.replace("bounds", subjectOf(chain))}>{text.bounds.change}</Button>
    </div>
  );
}
