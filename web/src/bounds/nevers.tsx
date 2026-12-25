import type { Never, Provider } from "@/api/types";
import { Switch } from "@/components/ui/switch";
import { providerNames, text } from "@/text";
import { nevers, onlySaidTo } from "./bounds";

interface NeversProps {
  /** What is left alone here. */
  value: readonly Never[];
  onChange(what: Never, on: boolean): void;
  /** Who is meant, when it is known. */
  providers: readonly Provider[];
}

/** What an agent leaves alone. Where the app cannot hold a program to it, that is said beside it. */
export function Nevers({ value, onChange, providers }: NeversProps) {
  const words = text.bounds;
  return (
    <ul aria-label={words.never} className="divide-y rounded-xl border bg-card">
      {nevers.map((what) => {
        const [name, hint] = words.nevers[what];
        const said = onlySaidTo(what, providers).map((provider) => providerNames[provider]);
        return (
          <li key={what} className="px-3.5 py-1.5 text-small">
            <Switch
              label={name}
              hint={said.length > 0 ? `${hint} ${words.onlySaid(said)}` : hint}
              on={value.includes(what)}
              onChange={(on) => onChange(what, on)}
            />
          </li>
        );
      })}
    </ul>
  );
}
