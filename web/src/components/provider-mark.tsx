import type { ReactElement } from "react";
import type { Provider } from "@/api/types";
import { cn } from "@/lib/cn";

/**
 * A shape and a hue for each provider. The shapes are drawn around the centre of the square,
 * so the mark can turn in place while its member is at work.
 */
const shapes: Record<Provider, { path: string; color: string }> = {
  claude: { path: "M12 3.2v17.6M4.4 7.6l15.2 8.8M4.4 16.4l15.2-8.8", color: "text-claude" },
  codex: { path: "M12 3.2l7.6 4.4v8.8L12 20.8l-7.6-4.4V7.6z", color: "text-codex" },
  antigravity: { path: "M12 2.8l8 13.8H4z", color: "text-antigravity" },
};

interface ProviderMarkProps {
  provider: Provider;
  busy?: boolean;
  className?: string;
}

/** Always next to the name, or with a name for those who listen: the mark alone says nothing. */
export function ProviderMark({ provider, busy, className }: ProviderMarkProps) {
  const { path, color } = shapes[provider];
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-busy={busy || undefined}
      className={cn("size-4 shrink-0", color, busy && "animate-turn", className)}
    >
      <path d={path} />
    </svg>
  );
}

/** The same for a place that takes a picture without asking whose it is, like a menu. */
export const marks: Record<Provider, () => ReactElement> = {
  claude: () => <ProviderMark provider="claude" />,
  codex: () => <ProviderMark provider="codex" />,
  antigravity: () => <ProviderMark provider="antigravity" />,
};
