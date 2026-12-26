import { FilesChoice } from "@/before/files-choice";
import type { FilesOfPlace } from "@/before/use-files-before";
import { Button } from "@/components/ui/button";
import { atWork } from "@/state/chat-actions";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import { leaveLook } from "./looking";

/**
 * Over the field while another version of the chat is on the screen: where the next words would go, whom they would stop, and whether
 * the files go back with them. The place that speaks is always there, because VoiceOver reads what changes and not what comes.
 */
export function OtherVersion({ isShown, back: { list, choice, choose } }: { isShown: boolean; back: FilesOfPlace }) {
  const { chat, name } = usePeople();
  const busy = atWork(chat).map(({ id }) => name(id));
  const words = [text.ways.looking, ...(busy.length > 0 ? [text.ways.stops(busy)] : [])].join(" ");
  return (
    <>
      <p role="status" className="sr-only">
        {isShown ? words : null}
      </p>
      {isShown ? (
        <div className="flex flex-col rounded-xl bg-raised py-1 ps-3.5 pe-1 text-small text-soft-foreground md:ps-4">
          <div className="flex items-center gap-3">
            <p aria-hidden="true" className="min-w-0 flex-1 py-1.5">
              {words}
            </p>
            <Button variant="ghost" size="compact" onClick={() => leaveLook(chat.id)}>
              {text.ways.back}
            </Button>
          </div>
          {/* In silence when there is nothing to take back: then everything stays as it is, as with any other message */}
          {list && !list.no && list.files.length > 0 ? (
            <div className="pe-3 pb-0.5">
              <FilesChoice label={text.before.withWay} list={list} choice={choice} onChoose={choose} />
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
