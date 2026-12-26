import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { setSettings, useSetting } from "@/state/settings";
import { text } from "@/text";
import { PalettePicture } from "@/wardrobe/palette-picture";
import type { DeedId } from "./deeds";
import { nameOf, rewards, type Thing } from "./rewards";

const asItIs = (value: unknown) => value;

/** What has come with a deed. It is put on right here, and the page behind the window wears it at once. */
export function RewardRow({ id, className }: { id: DeedId; className?: string }) {
  const thing = rewards[id];
  const words = text.chronicle.reward;
  const worn = useSetting(thing.kind, asItIs);
  const isWorn = worn === thing.name;
  // What was worn before, for whoever only wanted to try. After a visit elsewhere it is the usual one.
  const before = useRef<unknown>(undefined);
  const wear = () => {
    before.current = worn;
    void setSettings({ [thing.kind]: thing.name });
  };
  const giveBack = () => void setSettings({ [thing.kind]: before.current ?? null });
  return (
    <div className={className}>
      <RewardPicture thing={thing} />
      <p className="min-w-0 flex-1 text-small text-balance">
        <span className="block font-medium">{nameOf(thing)}</span>
        <span className="text-muted-foreground">{words[thing.kind]}</span>
      </p>
      <Button variant={isWorn ? "ghost" : "secondary"} size="compact" aria-label={`${isWorn ? words.giveBack : words.wear}: ${nameOf(thing)}`} onClick={isWorn ? giveBack : wear}>
        {isWorn ? words.giveBack : words.wear}
      </Button>
    </div>
  );
}

/** Small: beside a line of words. */
export function RewardPicture({ thing }: { thing: Thing }) {
  if (thing.kind === "palette") {
    return (
      <span className="h-10 w-15 shrink-0">
        <PalettePicture palette={thing.name} className="w-36 origin-top-left scale-[calc(5/12)]" />
      </span>
    );
  }
  return (
    <span className="size-10 shrink-0 overflow-hidden rounded-[23%]">
      <img src={`/icons/choice/${thing.name}.svg`} alt="" decoding="async" className="size-full scale-[1.243]" />
    </span>
  );
}
