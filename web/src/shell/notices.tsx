import { X } from "lucide-react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { ROOMY, useMedia } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { hideNotice, holdNotice, letNoticeGo, notice } from "@/state/notice";
import { useStore } from "@/state/store";
import { text } from "@/text";

/**
 * Words about something that has just happened. They lie at the bottom, where the thumb can take back what it has done.
 * Where there is a composer the bottom belongs to it, and they lie near the top.
 */
export function Notices() {
  const current = useStore(notice, (value) => value);
  const roomy = useMedia(ROOMY);
  const [path] = useLocation();
  const hasComposer = /^\/(chat\/|w\/|new$)/.test(path) || (roomy && path === "/");
  // Whoever has just moved the card of a task often begins a chat about it next, and that button is at the bottom.
  const hasTask = useOverlay().name === "task";
  const isAlert = current !== null && !current.action;
  return (
    <div
      role={isAlert ? "alert" : "status"}
      // Named although the role says the same: a dialog hides everything around it but what is live by this very name.
      aria-live={isAlert ? "assertive" : "polite"}
      data-notices
      className={cn(
        // Over dialogs as well: on a phone some of them take the whole screen, and what is done there has to be told too.
        "pointer-events-none fixed inset-x-0 top-app-top z-50 flex h-app justify-center px-3",
        hasComposer ? "items-start pt-safe-top" : "items-end pb-safe-bottom",
      )}
    >
      {current ? (
        <div
          key={current.id}
          onPointerEnter={holdNotice}
          onPointerLeave={letNoticeGo}
          onFocus={holdNotice}
          onBlur={letNoticeGo}
          className={cn(
            "pointer-events-auto flex max-w-dialog min-w-0 animate-pop-in items-center gap-1 rounded-xl border bg-card py-1 ps-4 pe-1 text-small shadow-soft",
            // Below the header, or above what is at the bottom: the tabs of a phone, the button of a task.
            hasComposer ? "mt-18" : cn("max-md:mb-18", hasTask ? "mb-20" : "mb-6"),
          )}
        >
          <p className="me-1 line-clamp-3 min-w-0 py-1.5 wrap-anywhere">{current.text}</p>
          {[current.also, current.action].map((act) =>
            act ? (
              <Button key={act.label} variant="ghost" size="compact" className="text-primary-text" onClick={act.run}>
                {act.label}
              </Button>
            ) : null,
          )}
          <Button variant="ghost" size="icon" className="[&_svg]:size-4" aria-label={text.common.close} onClick={hideNotice}>
            <X />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
