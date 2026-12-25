import { useId, useState } from "react";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import type { Aside } from "./aside";

/** Before a message is sent anew: who is stopped by it, and that nobody takes the files back. Silence when neither is so. */
export function WhatHappens({ aside: { stops, files, hasCommands } }: { aside: Aside }) {
  const { name } = usePeople();
  const [isOpen, setOpen] = useState(false);
  const list = useId();
  const words = text.said;
  if (stops.length === 0 && files.length === 0 && !hasCommands) return null;
  return (
    <div className="flex flex-col gap-1 px-3.5 pb-2.5 text-small text-muted-foreground md:px-4">
      {stops.length > 0 ? <p>{words.stops(stops.map(({ id }) => name(id)))}</p> : null}
      {files.length > 0 ? (
        <>
          <p>
            {words.filesStay}{" "}
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={isOpen ? list : undefined}
              onClick={() => setOpen(!isOpen)}
              className="rounded-sm text-soft-foreground underline underline-offset-3 hover:text-foreground pointer-coarse:-my-3.25 pointer-coarse:py-3.25"
            >
              {words.changed(files.length)}
            </button>
          </p>
          {isOpen ? (
            <ul id={list} className="flex max-h-detail flex-col overflow-y-auto font-mono wrap-anywhere">
              {files.map((file) => (
                <li key={file}>{file}</li>
              ))}
              {hasCommands ? <li className="font-sans">{words.commandsToo}</li> : null}
            </ul>
          ) : null}
        </>
      ) : hasCommands ? (
        <p>
          {words.filesStay} {words.commandsOnly}
        </p>
      ) : null}
    </div>
  );
}
