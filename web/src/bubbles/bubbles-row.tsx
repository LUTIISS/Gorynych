import { ArrowUp, BookmarkPlus, EyeOff, History, PencilLine } from "lucide-react";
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
  const press = (bubble: Bubble) => (onSend && !bubble.isGrave ? onSend : onTake)(bubble);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, bubble: Bubble) => {
    const { key, metaKey, ctrlKey, altKey } = event;
    if (metaKey || ctrlKey || (altKey && key !== "Enter")) return;
    const step = { ArrowRight: 1, ArrowLeft: -1 }[key];
    if (step) {
      const all = [...(row.current?.querySelectorAll<HTMLElement>("[data-bubble]") ?? [])];
      all[(bubbles.indexOf(bubble) + step + all.length) % all.length]?.focus();
    } else if (key === "Enter") (altKey ? onTake : press)(bubble);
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
        // Whoever stands on the edge of the field keeps his place.
        floats && "absolute start-0 end-(--taken,0px) bottom-full mb-2",
      )}
    >
      {bubbles.map((bubble) => {
        const goesAtOnce = onSend !== undefined && !bubble.isGrave;
        const menu = menuOf(bubble.reply, onLeave, goesAtOnce ? () => onTake(bubble) : undefined);
        const Sign = goesAtOnce ? ArrowUp : PencilLine;
        const about = [
          onSend && (goesAtOnce ? text.bubbles.goesAtOnce : text.bubbles.goesIntoField),
          bubble.reply && aboutReply(bubble.reply),
        ];
        return (
          <WithContextMenu key={bubble.label} {...menu}>
            <span className="flex shrink-0 rounded-full border bg-card text-small">
              {bubble.reply ? <Origin reply={bubble.reply} menu={menu} says={bubble === first} /> : null}
              <button
                type="button"
                tabIndex={-1}
                data-bubble
                aria-description={about.filter(Boolean).join(". ") || undefined}
                onClick={(event) => (event.altKey ? onTake : press)(bubble)}
                // Only what is too long to be seen whole.
                title={bubble.label.length > 40 ? bubble.label : undefined}
                onKeyDown={(event) => onKeyDown(event, bubble)}
                className="flex h-control max-w-80 items-center gap-1.5 rounded-full px-3.5 text-soft-foreground transition-colors duration-150 not-first:ps-1 hover:text-foreground"
              >
                <span className="min-w-0 truncate">{bubble.label}</span>
                {/* What a press does with it */}
                {onSend ? <Sign className="-me-0.5 size-3.5 shrink-0 text-muted-foreground" /> : null}
              </button>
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

/** `onEdit`: into the field first, where a press alone would send it. */
function menuOf(reply: Reply | undefined, onLeave: () => void, onEdit: (() => void) | undefined): Menu {
  const editing = onEdit ? [{ label: text.bubbles.edit, icon: PencilLine, takesFocus: true, run: onEdit }] : [];
  if (!reply) return { groups: [editing] };
  // The button that has opened the menu may be gone then, so the field gets the focus. A phone would bring its keyboard.
  const andLeave = (act: (reply: Reply) => Promise<void>) => () => {
    if (!matchMedia(TOUCH).matches) onLeave();
    void act(reply);
  };
  return {
    about: aboutReply(reply),
    groups: [
      editing,
      [
        { label: text.bubbles.keep, icon: BookmarkPlus, takesFocus: true, run: andLeave(keep) },
        { label: text.bubbles.never, icon: EyeOff, takesFocus: true, run: andLeave(never) },
      ],
    ],
  };
}
