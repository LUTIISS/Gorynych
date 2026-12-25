import { X } from "lucide-react";
import { useState } from "react";
import type { Begun } from "@/api/types";
import { Button } from "@/components/ui/button";
import { way } from "@/files/files";
import { useData } from "@/state/data";
import { keeper, NEW, useDraft } from "@/state/drafts";
import { showNotice } from "@/state/notice";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { wordsOf } from "./begun-mark";

/**
 * Two devices were written on at the same moment, and none of the words is written over. The last of them stands in the field, and
 * the other one waits here. A press changes the two round.
 */
export function OtherDraft({ place }: { place: string }) {
  const mine = useDraft(place)?.id;
  const [dropped, setDropped] = useState<string>();
  const isOther = ({ id, chatId = NEW, choice }: Begun) =>
    chatId === place && choice?.kind !== "unsent" && id !== mine && id !== dropped && !keeper.isOver(id);
  const other = useData(({ begun }) => begun.findLast(isOther));
  // They would come along into the other one.
  const hasFilesOnTheWay = useStore(way.held, (all) => all[place]?.files.some(({ state }) => state !== "there") ?? false);
  if (!other) return null;
  const words = wordsOf(other.words, other.files);
  const take = async () => {
    if (!(await keeper.swap(place, other))) showNotice(text.begun.notNow);
  };
  return (
    <div role="group" aria-label={text.begun.other(other.device)} className="flex items-center gap-1 ps-3.5 text-small md:ps-4">
      {/* On a phone one line would be over before the first words of it */}
      <p className="line-clamp-2 min-w-0 flex-1 text-muted-foreground wrap-anywhere md:line-clamp-1">
        {text.begun.other(other.device)} <span className="text-soft-foreground">{words}</span>
      </p>
      <Button variant="ghost" size="compact" title={text.begun.takeText} disabled={hasFilesOnTheWay} onClick={() => void take()}>
        {text.begun.take}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={text.begun.drop(words)}
        title={text.begun.drop(words)}
        className="text-muted-foreground [&_svg]:size-4"
        onClick={() => {
          setDropped(other.id);
          keeper.end(other.id);
        }}
      >
        <X />
      </Button>
    </div>
  );
}
