import { ArrowUp, BookmarkPlus, EyeOff, History } from "lucide-react";
import type { KeyboardEvent, RefObject } from "react";
import type { Reply } from "@/api/types";
import { aboutReply, reasonOf } from "@/bubbles/about";
import type { Bubble } from "@/bubbles/bubbles";
import { keep, never } from "@/bubbles/replies";
import { type MenuGroups, MoreButton, WithContextMenu } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { TOUCH } from "@/lib/hooks";
import { text } from "@/text";

interface BubblesRowProps {
  row: RefObject<HTMLDivElement | null>;
  bubbles: Bubble[];
  /** Into the field, to be changed there. */
  onTake(bubble: Bubble): void;
  /** At once. Without it nothing here can be sent. */
  onSend?(bubble: Bubble): void;
  /** The field gets the focus back. A letter that is being pressed goes on into it. */
  onLeave(): void;
  /** The first one that comes from the person's messages says so in words, once. */
  isNew: boolean;
  /** Above what is around it, without taking any room. */
  floats: boolean;
}

/**
 * What could be said next, over the empty field. In a chat it lies above the end of it: it goes with the first letter, and
 * nothing may move then. Tab passes it by, an arrow up from the empty field leads here.
 */
export function BubblesRow({ row, bubbles, onTake, onSend, onLeave, isNew, floats }: BubblesRowProps) {
  const first = isNew ? bubbles.find(({ reply }) => reply) : undefined;
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, bubble: Bubble) => {
    const { key, metaKey, ctrlKey, altKey } = event;
    if (metaKey || ctrlKey || altKey) return;
    const step = { ArrowRight: 1, ArrowLeft: -1 }[key];
    if (step) {
      const all = [...(row.current?.querySelectorAll<HTMLElement>("[data-bubble]") ?? [])];
      all[(bubbles.indexOf(bubble) + step + all.length) % all.length]?.focus();
    } else if (key === "Enter") (onSend && !bubble.isGrave ? onSend : onTake)(bubble);
    else if (key === "ArrowDown" || key === "Escape") onLeave();
    else {
      // The field takes the letter itself, as if it had had the focus all the time. A space presses the bubble.
      if (key.length === 1 && key !== " ") onLeave();
      return;
    }
    event.preventDefault();
  };

  return (
    <div
      ref={row}
      role="group"
      aria-label={text.bubbles.group}
      className={cn(
        // Nothing in it is to be selected: a finger that holds a bubble wants its menu.
        "no-scrollbar fade-aside flex animate-fade-in gap-1.5 overflow-x-auto overscroll-x-contain py-0.5 ps-0.5 select-none",
        // A companion on the edge of the field keeps his place.
        floats && "absolute start-0 end-(--companion,0px) bottom-full mb-2",
      )}
    >
      {bubbles.map((bubble) => {
        const menu = menuOf(bubble.reply, onLeave);
        return (
          <WithContextMenu key={bubble.label} {...menu}>
            <span className="flex shrink-0 rounded-full border bg-card text-small">
              {bubble.reply ? <Origin reply={bubble.reply} menu={menu} says={bubble === first} /> : null}
              <button
                type="button"
                tabIndex={-1}
                data-bubble
                aria-description={bubble.reply ? aboutReply(bubble.reply) : undefined}
                onClick={() => onTake(bubble)}
                // Only what is too long to be seen whole.
                title={bubble.label.length > 40 ? bubble.label : undefined}
                onKeyDown={(event) => onKeyDown(event, bubble)}
                className="h-control max-w-80 truncate rounded-full px-3.5 text-soft-foreground transition-colors duration-150 not-first:ps-1 not-last:pe-1.5 hover:text-foreground"
              >
                {bubble.label}
              </button>
              {onSend && !bubble.isGrave ? (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={text.bubbles.send(bubble.label)}
                  title={text.bubbles.send(bubble.label)}
                  onClick={() => onSend(bubble)}
                  className="flex h-control min-w-8 items-center justify-center rounded-e-full pe-2 ps-1 text-muted-foreground transition-colors duration-150 hover:text-foreground pointer-coarse:min-w-control"
                >
                  <ArrowUp className="size-3.5" />
                </button>
              ) : null}
            </span>
          </WithContextMenu>
        );
      })}
    </div>
  );
}

interface Menu {
  about?: string;
  groups: MenuGroups;
}

/**
 * The clock that looks back, as search engines have it beside what one has looked for before. A mouse presses it, a finger
 * holds the whole bubble, and both find the same.
 */
function Origin({ reply, menu, says }: { reply: Reply; menu: Menu; says: boolean }) {
  return (
    <>
      <MoreButton
        label={text.bubbles.aboutOne(reply.words)}
        tip={aboutReply(reply)}
        icon={History}
        align="start"
        tabIndex={-1}
        className="-me-1 w-8 rounded-s-full rounded-e-none ps-1 text-muted-foreground hover:not-disabled:bg-transparent pointer-coarse:hidden [&_svg]:size-3.5"
        {...menu}
      />
      <span aria-hidden="true" className="flex items-center ps-3 pe-0.5 text-muted-foreground pointer-fine:hidden">
        <History className="size-3.5" />
      </span>
      {says ? (
        <span className="flex items-center ps-1 whitespace-nowrap text-muted-foreground">{reasonOf(reply)}:</span>
      ) : null}
    </>
  );
}

function menuOf(reply: Reply | undefined, onLeave: () => void): Menu {
  if (!reply) return { groups: [] };
  // The button that has opened the menu may be gone then, so the field gets the focus. A phone would bring its keyboard.
  const andLeave = (act: (reply: Reply) => Promise<void>) => () => {
    if (!matchMedia(TOUCH).matches) onLeave();
    void act(reply);
  };
  return {
    about: aboutReply(reply),
    groups: [
      [
        { label: text.bubbles.keep, icon: BookmarkPlus, takesFocus: true, run: andLeave(keep) },
        { label: text.bubbles.never, icon: EyeOff, takesFocus: true, run: andLeave(never) },
      ],
    ],
  };
}
