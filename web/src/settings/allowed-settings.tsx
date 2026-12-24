import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { toolName } from "@/lib/names";
import { byKeyboard } from "@/lib/opener";
import { Labelled } from "@/settings/parts";
import { list, setSettings, useSetting } from "@/state/settings";
import { text } from "@/text";

/** What was allowed for good, and the way to take it back. The core adds to the list, see "What an agent may do" in docs/api.md. */
export function AllowedSettings() {
  const allowed = useSetting("allowed", list);
  const rows = useRef<HTMLUListElement>(null);
  if (allowed.length === 0) return null;
  const words = text.setup;

  const remove = (name: string, row: HTMLElement | null) => {
    // The button goes with its row, and the keyboard goes on in the next one or at the top of the section.
    const next = row?.nextElementSibling ?? row?.previousElementSibling;
    const goOn = next?.querySelector("button") ?? rows.current?.closest("section")?.querySelector("h2");
    if (byKeyboard()) goOn?.focus();
    const left = allowed.filter((other) => other !== name);
    void setSettings({ allowed: left.length > 0 ? left : null });
  };
  return (
    <Labelled label={words.allowed} hint={words.allowedText}>
      <ul ref={rows} aria-label={words.allowed} className="w-full divide-y rounded-xl border bg-card text-small">
        {allowed.map((name) => (
          <li key={name} className="flex items-center gap-3 py-1 ps-4 pe-1.5">
            <span className="min-w-0 flex-1 py-1.5 font-medium wrap-anywhere">{toolName(name)}</span>
            <Button
              variant="ghost"
              size="compact"
              aria-label={words.allowedRemoveLabel(toolName(name))}
              onClick={(event) => remove(name, event.currentTarget.closest("li"))}
            >
              {words.allowedRemove}
            </Button>
          </li>
        ))}
      </ul>
    </Labelled>
  );
}
