import type { Provider, Session } from "@/api/types";
import { cn } from "@/lib/cn";

const colors: Record<Provider, string> = { claude: "fill-claude", codex: "fill-codex", antigravity: "fill-antigravity" };

/** From the left to the right, and how high each one stands when nothing may move. */
const voices = [
  { x: 3.9, height: 3.2 },
  { x: 6.3, height: 4.8 },
  { x: 8.7, height: 2.4 },
];

/**
 * The window of a terminal, and in it what goes on there: at work the three voices of a chat at work, otherwise a prompt
 * that waits for somebody to type. As large as the other signs before a title, see StatusSlot.
 */
export function TerminalSign({ of: { live, provider }, className }: { of: Pick<Session, "live" | "provider">; className?: string }) {
  return (
    <svg
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      data-status={live === "working" ? "works" : "quiet"}
      className={cn("size-3.5 shrink-0 text-muted-foreground", className)}
    >
      <rect x="0.7" y="1.4" width="12.6" height="11.2" rx="2.4" stroke="currentColor" strokeWidth="1.3" />
      {live === "working" ? (
        voices.map(({ x, height }, place) => (
          <rect
            key={x}
            x={x}
            y={9.6 - height}
            width="1.5"
            height={height}
            rx="0.75"
            className={cn("origin-bottom animate-voice [transform-box:fill-box]", colors[provider])}
            style={{ animationDelay: `${place * 0.22}s` }}
          />
        ))
      ) : (
        <path d="M3.9 5.1l2 1.9-2 1.9M7.5 9.1h2.7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}
