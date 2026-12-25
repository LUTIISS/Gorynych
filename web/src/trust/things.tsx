import type { BroughtThing } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Pill } from "@/components/ui/pill";
import { providerNames, text } from "@/text";
import { graveOf, isChanged, placeIn, titleOf } from "./brought";

interface ThingsProps {
  things: BroughtThing[];
  /** Their files are shown from here. */
  folder: string;
  /** Shows the file in which one of them stands. Without it the path is only read. */
  onOpen?(file: string): void;
}

/** Everything that a folder brings: what it is, the command as it is written there, and where that is. */
export function Things({ things, folder, onOpen }: ThingsProps) {
  const hasOld = isChanged(things);
  const programs = [...new Set(things.map(({ of }) => of))];
  return (
    <div className="flex flex-col gap-4">
      {programs.map((program) => (
        <section key={program} aria-label={providerNames[program]} className="flex flex-col gap-2">
          {programs.length > 1 ? (
            <h3 className="flex items-center gap-2 text-small font-medium text-soft-foreground">
              <ProviderMark provider={program} />
              {providerNames[program]}
            </h3>
          ) : null}
          <ul className="divide-y rounded-xl border bg-card text-small">
            {things
              .filter(({ of }) => of === program)
              .map((thing, at) => (
                <Row key={at} thing={thing} isMarked={hasOld && thing.isNew} place={placeIn(folder, thing.file)} onOpen={onOpen} />
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Row({ thing, isMarked, place, onOpen }: { thing: BroughtThing; isMarked: boolean; place: string } & Pick<ThingsProps, "onOpen">) {
  const words = text.trust;
  const { what, file } = thing;
  const grave = graveOf(thing);
  return (
    <li className="flex flex-col gap-1 px-4 py-2.5">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
        <span className="min-w-0 wrap-anywhere">{titleOf(thing)}</span>
        {isMarked ? <Pill tone="warning">{words.isNew}</Pill> : null}
      </p>
      {grave ? <p className="text-danger">{grave}</p> : null}
      {what ? (
        // The whole of it can be read, and a long one does not push the others away.
        <p dir="ltr" tabIndex={0} className="scroller max-h-40 rounded-sm font-mono whitespace-pre-wrap text-soft-foreground wrap-anywhere">
          {what}
        </p>
      ) : null}
      {onOpen ? (
        <button
          type="button"
          aria-label={words.openFile(place)}
          onClick={() => onOpen(file)}
          className="-my-1 flex min-h-8 items-center self-start rounded-sm text-start text-primary-text wrap-anywhere hover:underline pointer-coarse:-my-2 pointer-coarse:min-h-control"
        >
          {place}
        </button>
      ) : (
        <p className="text-muted-foreground wrap-anywhere">{place}</p>
      )}
    </li>
  );
}
