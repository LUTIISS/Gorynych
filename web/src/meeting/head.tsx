import type { AccountStatus, Provider } from "@/api/types";
import { type Posture, postures } from "@/heads/postures";
import { cn } from "@/lib/cn";

const colors: Record<Provider, string> = { claude: "fill-claude", codex: "fill-codex", antigravity: "fill-antigravity" };

/** How far a head is still behind the edge: a program that is not there yet has only shown the top of it. */
const behind: Record<AccountStatus, string> = {
  ready: "0%",
  checking: "34%",
  problem: "46%",
  signed_out: "46%",
  not_installed: "66%",
};

interface HeadProps {
  provider: Provider;
  posture: Posture;
  status?: AccountStatus;
  /** Which one it is: they come up one after the other. */
  place: number;
  className?: string;
}

/** A head that comes up over the edge it stands on. What it means stands beside it in words. */
export function Head({ provider, posture, status = "ready", place, className }: HeadProps) {
  return (
    <span aria-hidden="true" className={cn("block overflow-hidden", className)}>
      <span className="block h-full animate-rise" style={{ animationDelay: `${place * 140}ms` }}>
        <svg
          viewBox="-8 -13 40 40"
          data-head-of={provider}
          data-status={status}
          className="mx-auto h-full transition-transform duration-500 ease-(--ease-out)"
          style={{ transform: `translateY(${behind[status]})` }}
        >
          <path d={postures[posture].way} fillRule="evenodd" className={cn(colors[provider], status === "not_installed" && "opacity-60")} />
        </svg>
      </span>
    </span>
  );
}
