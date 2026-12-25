import { Button } from "@/components/ui/button";
import { atWork } from "@/state/chat-actions";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import { leaveLook } from "./looking";

/**
 * Over the field while another version of the chat is on the screen: where the next words would go, and whom they would stop.
 * The place that speaks is always there, because VoiceOver reads what changes and not what comes.
 */
export function OtherVersion({ isShown }: { isShown: boolean }) {
  const { chat, name } = usePeople();
  const busy = atWork(chat).map(({ id }) => name(id));
  const words = [text.ways.looking, ...(busy.length > 0 ? [text.ways.stops(busy)] : [])].join(" ");
  return (
    <>
      <p role="status" className="sr-only">
        {isShown ? words : null}
      </p>
      {isShown ? (
        <div className="flex items-center gap-3 rounded-xl bg-raised py-1 ps-3.5 pe-1 text-small text-soft-foreground md:ps-4">
          <p aria-hidden="true" className="min-w-0 flex-1 py-1.5">
            {words}
          </p>
          <Button variant="ghost" size="compact" onClick={() => leaveLook(chat.id)}>
            {text.ways.back}
          </Button>
        </div>
      ) : null}
    </>
  );
}
