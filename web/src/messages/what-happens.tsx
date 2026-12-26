import { useId, useState } from "react";
import { nothingLeft } from "@/before/before";
import { FilesChoice } from "@/before/files-choice";
import type { FilesOfPlace } from "@/before/use-files-before";
import { useSlow } from "@/lib/use-slow";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import type { Aside } from "./aside";

const link =
  "rounded-sm text-soft-foreground underline underline-offset-3 hover:text-foreground pointer-coarse:-my-3.25 pointer-coarse:py-3.25";

interface WhatHappensProps {
  aside: Aside;
  back: FilesOfPlace;
  /** Why the message is here again although it was sent. */
  problem?: string;
}

/** Before a message is sent anew: who is stopped by it, and what becomes of the files. Silence when there is nothing to say. */
export function WhatHappens({ aside, back, problem }: WhatHappensProps) {
  const { name } = usePeople();
  const { stops } = aside;
  const files = <Files aside={aside} back={back} isOpenAtFirst={problem !== undefined} />;
  return (
    <div className="flex flex-col gap-1 px-3.5 pb-2.5 text-small text-muted-foreground empty:hidden md:px-4">
      {problem ? (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      ) : null}
      {stops.length > 0 ? <p>{text.said.stops(stops.map(({ id }) => name(id)))}</p> : null}
      {files}
    </div>
  );
}

function Files({ aside, back: { list, problem, again, choice, choose }, isOpenAtFirst }: { aside: Aside; back: FilesOfPlace; isOpenAtFirst: boolean }) {
  const words = text.before;
  /** As far as the chat says so. What only a helper of an agent has done is known to the Mac alone. */
  const isChanged = aside.files.length > 0 || aside.hasCommands;
  const isSlow = useSlow(list === undefined && problem === undefined);
  if (list && !list.no && list.files.length > 0) {
    return <FilesChoice label={words.withMessage} list={list} choice={choice} onChoose={choose} isOpenAtFirst={isOpenAtFirst} />;
  }
  if (!isChanged) return null;
  if (list?.no || problem !== undefined) {
    return (
      <>
        <AsNamed aside={aside} />
        {list?.no && list.no !== "off" ? <p>{words.no[list.no]}</p> : null}
        {problem === undefined ? null : (
          <p>
            {words.failed(problem)}{" "}
            <button type="button" onClick={again} className={link}>
              {text.common.retry}
            </button>
          </p>
        )}
      </>
    );
  }
  if (list) return <p>{nothingLeft(list)}</p>;
  // The place is kept, so that nothing jumps when the answer comes.
  return <p className="flex min-h-8 items-center pointer-coarse:min-h-control">{isSlow ? words.looking : null}</p>;
}

/** Nobody can take anything back, so there is only the word about it, and which files agents have named. */
function AsNamed({ aside: { files, hasCommands } }: { aside: Aside }) {
  const [isOpen, setOpen] = useState(false);
  const list = useId();
  const words = text.said;
  if (files.length === 0) {
    return (
      <p>
        {words.filesStay} {words.commandsOnly}
      </p>
    );
  }
  return (
    <>
      <p>
        {words.filesStay}{" "}
        <button type="button" aria-expanded={isOpen} aria-controls={isOpen ? list : undefined} onClick={() => setOpen(!isOpen)} className={link}>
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
  );
}
