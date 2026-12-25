import { Check, Play } from "lucide-react";
import { navigate } from "wouter/use-browser-location";
import { repeatNow } from "@/api/calls";
import { isRefusal, problemText } from "@/api/request";
import type { Repeat } from "@/api/types";
import { Button } from "@/components/ui/button";
import type { MenuAction } from "@/components/ui/menu";
import { Tip } from "@/components/ui/tooltip";
import { newKey } from "@/lib/key";
import { chatAddress } from "@/lib/windows";
import { putChat } from "@/state/data";
import { hideNotice, showNotice } from "@/state/notice";
import { inSight } from "@/state/reading";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";

/** Those that were begun by hand a moment ago. Their buttons say so, and the second half of a double click does nothing. */
const begun = createStore<ReadonlySet<string>>(new Set());
const MOMENT = 2500;
/** Until the Mac has answered, another try is the same one. */
const keys = new Map<string, string>();

function mark(id: string, isBegun: boolean) {
  const next = new Set(begun.get());
  if (isBegun) next.add(id);
  else next.delete(id);
  begun.set(next);
}

/** The person does not wait for the clock. Where the chat is not in front of them, a notice leads there. */
export async function runNow({ id, chatId, text: said }: Repeat): Promise<void> {
  const words = text.clock;
  const key = keys.get(id) ?? newKey();
  keys.set(id, key);
  mark(id, true);
  try {
    const { waits, ...more } = await repeatNow(id, key);
    keys.delete(id);
    if ("chat" in more) putChat(more.chat);
    setTimeout(() => mark(id, false), MOMENT);
    if (inSight.get() === chatId) return;
    const open = () => {
      hideNotice();
      navigate(chatAddress(chatId));
    };
    showNotice(waits === undefined ? words.begun(said) : words.waits(said), { label: words.open, run: open });
  } catch (error) {
    if (isRefusal(error)) keys.delete(id);
    mark(id, false);
    showNotice(words.notBegun(problemText(error)));
  }
}

const LONGEST = 40;
const shortly = (words: string) => (words.length > LONGEST ? `${words.slice(0, LONGEST).trimEnd()}…` : words);

/** For the menu of a chat. Where there are several, each says what it is. */
export const runsOf = (repeats: Repeat[]): MenuAction[] =>
  repeats.map((repeat) => ({
    label: repeats.length === 1 ? text.clock.now : text.clock.nowOf(shortly(repeat.text)),
    icon: Play,
    run: () => void runNow(repeat),
  }));

export function RunButton({ repeat, disabled, className }: { repeat: Repeat; disabled?: boolean; className?: string }) {
  const isBegun = useStore(begun, (ids) => ids.has(repeat.id));
  const words = text.clock;
  return (
    <Tip label={isBegun ? words.isBegun : words.now}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={isBegun ? words.isBegun : words.nowOf(repeat.text)}
        aria-disabled={isBegun}
        disabled={disabled}
        onClick={isBegun ? undefined : () => void runNow(repeat)}
        className={className}
      >
        {isBegun ? <Check /> : <Play />}
      </Button>
    </Tip>
  );
}
