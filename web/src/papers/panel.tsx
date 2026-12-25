import { useEffect, useLayoutEffect, useRef } from "react";
import { Broken } from "@/components/broken";
import { Side } from "@/components/side";
import { OverviewPanel } from "@/overview/panel";
import { text } from "@/text";
import { isIdle } from "@/lib/focus";
import { byKeyboard } from "@/lib/opener";
import { intoField, useHasField } from "@/state/field";
import { isCovered } from "@/state/shortcuts";
import { type Desk, putAway } from "./desk";
import { LEAST, useBeside, usePaperWidth } from "./here";
import { PaperView } from "./paper-view";
import { openedFrom } from "./use-open";

/** What stands beside a chat: the files that are open, and otherwise the overview of its project. */
export function BesideChat() {
  const beside = useBeside();
  return beside ? <PaperPanel {...beside} /> : <OverviewPanel />;
}

function PaperPanel({ chatId, desk }: { chatId: string; desk: Desk }) {
  const { width, most, keep, forget } = usePaperWidth();
  const hasField = useHasField();
  const box = useRef<HTMLDivElement>(null);

  // Whoever has opened it with a key reads on with the keys: the arrows lead from page to page at once.
  useEffect(() => {
    if (byKeyboard() && box.current && !box.current.contains(document.activeElement)) box.current.focus();
  }, [desk.active]);

  const close = () => {
    const from = openedFrom();
    const isInside = box.current?.contains(document.activeElement);
    putAway(chatId, desk.active);
    // Whoever has read here with the keys is where they were before. For all others it would only be a jump of the chat.
    if (byKeyboard() && isInside) from?.focus();
  };
  const latest = useRef(close);
  useLayoutEffect(() => {
    latest.current = close;
  });
  // Whoever has opened it with the mouse has the focus nowhere, or still in the message. Escape closes it from there as well.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented || isCovered()) return;
      const { activeElement: focused } = document;
      const isMine = isIdle(focused) || box.current?.contains(focused) || focused?.matches("textarea[name=message]");
      if (!isMine) return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <Side label={text.papers.panel} widthLabel={text.papers.width} width={width} least={LEAST} most={most} onWidth={keep} onUsual={forget}>
      <div ref={box} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
        <Broken key={chatId} where="file">
          <PaperView
            chatId={chatId}
            desk={desk}
            title={(name) => <h2 className="text-title font-semibold">{name}</h2>}
            onClose={close}
            onSay={hasField ? intoField : undefined}
          />
        </Broken>
      </div>
    </Side>
  );
}
