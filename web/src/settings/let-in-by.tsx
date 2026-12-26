import { useId } from "react";
import type { Device } from "@/api/types";
import { TickLine } from "@/components/ui/tick";
import { clock, day } from "@/lib/time";
import { text } from "@/text";

/** Whose link or whose yes has let it in. A phone that was taken off the list may have left somebody behind. */
export function LetInBy({ device: { by }, among }: { device: Device; among: Device[] }) {
  if (by === undefined) return null;
  const name = among.find(({ id }) => id === by)?.name;
  return <p className="text-small text-pretty wrap-anywhere text-muted-foreground">{name === undefined ? text.devices.byGone : text.devices.by(name)}</p>;
}

interface BroughtProps {
  devices: Device[];
  /** Those that stay. */
  spared: ReadonlySet<string>;
  onSpare(spared: ReadonlySet<string>): void;
  now: number;
}

/** Before a phone is disconnected: whom it has let in. If it is lost, so may they be, and nobody remembers that by himself. */
export function Brought({ devices, spared, onSpare, now }: BroughtProps) {
  const words = text.devices;
  const title = useId();
  const spare = (id: string, stays: boolean) => onSpare(new Set(stays ? [...spared, id] : [...spared].filter((one) => one !== id)));
  return (
    <div role="group" aria-labelledby={title} className="mt-4 flex flex-col border-t pt-4">
      <p id={title} className="font-medium">
        {words.brought}
      </p>
      {devices.map(({ id, name, createdAt }) => (
        <TickLine
          key={id}
          on={!spared.has(id)}
          label={name}
          // With the time of day: whoever has lost a phone at noon knows what came after that.
          hint={words.since(`${day(createdAt, now)}, ${clock(createdAt)}`)}
          onChange={(on) => spare(id, !on)}
        />
      ))}
      <p className="text-small text-pretty text-muted-foreground">{words.broughtText}</p>
    </div>
  );
}
