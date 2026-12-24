import { useState } from "react";
import { lockedPageAddress } from "@/api/calls";
import type { Sight } from "@/api/types";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import type { OpenPaper } from "./desk";
import { Foot, Note } from "./foot";
import type { ReadPlace } from "./use-read-place";
import { Written } from "./written";

interface WebPageProps extends ReadPlace {
  chatId: string;
  sight: Sight;
  goal: OpenPaper["goal"];
}

/**
 * A page that an agent has made, as it looks and as it is written. It is foreign, so it stands in a locked frame: no scripts, nothing
 * from the net, no way to this page and its login. The Mac has taken out whatever could call out (docs/api.md).
 */
export function WebPage({ chatId, sight, goal, ...reading }: WebPageProps) {
  const [isCode, setCode] = useState(goal !== undefined);
  const { name, path, version } = sight;
  const words = text.papers.web;
  const choice = (
    <div role="group" aria-label={words.as} className="flex gap-0.5">
      {([false, true] as const).map((one) => (
        <button
          key={String(one)}
          type="button"
          aria-pressed={one === isCode}
          onClick={() => setCode(one)}
          className={cn(
            "h-control rounded-lg px-3 text-small font-medium",
            one === isCode ? "bg-selected shadow-soft" : "text-soft-foreground hover:bg-hover",
          )}
        >
          {one ? words.code : words.look}
        </button>
      ))}
    </div>
  );
  if (isCode) return <Written chatId={chatId} sight={sight} goal={goal} {...reading} foot={choice} />;
  return (
    <>
      <iframe
        key={version}
        sandbox=""
        referrerPolicy="no-referrer"
        src={lockedPageAddress(chatId, path, version)}
        title={name}
        className="min-h-0 w-full flex-1 bg-paper"
      />
      <Note>{words.locked}</Note>
      <Foot>{choice}</Foot>
    </>
  );
}
