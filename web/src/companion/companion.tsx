import { type MouseEvent, useEffect, useRef, useState } from "react";
import type { Provider } from "@/api/types";
import { WithContextMenu } from "@/components/ui/menu";
import { type Doing, doingOf } from "@/heads/doing";
import { useSpeaksAny } from "@/heads/talking";
import { useInSight, useNow } from "@/lib/hooks";
import { waiting, working } from "@/lib/chats";
import { useData } from "@/state/data";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import { choicesFor } from "./choices";
import { type AtWork, Figure } from "./figure";
import type { Pose } from "./kit";
import { type Companion, moodOf, wasHard } from "./mood";

/** How long a salute and a walk take, and how often he stretches his legs. The styles have the same times. */
const TAKES = { done: 2_600, walks: 7_000 } as const;
const HOUR = 60 * 60_000;
/** The pointer has to stay on the other side for a moment before he turns around for it. */
const PATIENCE = 700;
/** Whoever presses him goes on writing where they were. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

interface CompanionProps {
  who: Companion;
  isTyping: boolean;
}

/**
 * He stands on the upper edge of the field or of what lies on it, at its right end, and shows how things are: he works while they work, brings a letter
 * when somebody waits for the person, salutes what was hard, sleeps at night. All of it is written elsewhere as well, so for
 * those who listen he is not there. He never says anything and never comes back by himself. Each chat has him anew, or he would
 * salute in one for what was hard in another.
 */
export default function OverTheField({ who, isTyping }: CompanionProps) {
  const { chat } = usePeople();
  const [shown, setShown] = useState<HTMLButtonElement | null>(null);
  const inSight = useInSight(shown);
  const accounts = useData((data) => data.accounts);
  const now = useNow();
  const mood = moodOf({ chat, accounts, isTyping, now });
  const isBusy = useSpeaksAny(chat.members) && inSight;
  // While the person types he sits, and the work goes on all the same.
  const once = useOnce(chat.id, working(chat).length > 0, mood === "rests" && inSight);
  const atWork = useAtWork();
  const looksLeft = useSideOfPointer(shown, mood === "rests" && once === undefined);
  // Whoever is needed comes before everything that he does for himself.
  const pose: Pose = mood === "needed" ? mood : (once ?? mood);

  /** What he has brought lies open in the chat. */
  const showQuestion = () => document.querySelector("[data-open-ask]")?.scrollIntoView({ block: "center", behavior: "smooth" });

  return (
    <WithContextMenu groups={choicesFor(who)}>
      <button
        ref={setShown}
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        data-companion={who}
        title={mood === "needed" ? text.companion.needed : text.companion.names[who]}
        onMouseDown={keepFocus}
        onClick={mood === "needed" ? showQuestion : undefined}
        className="absolute end-3 bottom-full flex h-12 w-17 animate-fade-in cursor-default items-end outline-none select-none"
      >
        <span className={pose === "walks" ? "animate-stroll" : undefined}>
          <span className="block transition-transform duration-200" style={{ transform: looksLeft ? "scaleX(-1)" : undefined }}>
            <Figure who={who} pose={pose} atWork={atWork} busy={isBusy} className="h-12" />
          </span>
        </span>
      </button>
    </WithContextMenu>
  );
}

/** What each program does in this chat. Of two of the same program the one that needs the person counts first. */
function useAtWork(): AtWork {
  const { chat } = usePeople();
  const all = useData(({ live }) =>
    [...working(chat), ...waiting(chat)].map((member) => `${member.provider}:${doingOf(member, live[member.id], member.id === chat.check?.by)}`).join(),
  );
  return Object.fromEntries(all.split(",").filter(Boolean).map((one) => one.split(":") as [Provider, Doing]));
}

/** What he does once: a salute when hard work has ended before his eyes, and a short walk now and then while nothing goes on. */
function useOnce(chatId: string, works: boolean, isFree: boolean): keyof typeof TAKES | undefined {
  const [once, setOnce] = useState<keyof typeof TAKES>();
  const since = useRef<number>(undefined);
  const { chat } = usePeople();
  const events = useData((data) => data.history[chatId]?.events);
  const latest = useRef({ chat, events });
  useEffect(() => {
    latest.current = { chat, events };
  });

  useEffect(() => {
    if (works) {
      since.current = Date.now();
      return;
    }
    if (since.current === undefined) return;
    const lasted = Date.now() - since.current;
    since.current = undefined;
    const { chat, events = [] } = latest.current;
    const asked = events.findLastIndex(({ body }) => body.kind === "user");
    if (wasHard(chat, lasted, events.slice(asked + 1))) setOnce("done");
  }, [works]);

  useEffect(() => {
    if (!isFree) return;
    const timer = setInterval(() => setOnce("walks"), HOUR);
    return () => clearInterval(timer);
  }, [isFree]);

  useEffect(() => {
    if (!once) return;
    const timer = setTimeout(setOnce, TAKES[once], undefined);
    return () => clearTimeout(timer);
  }, [once]);
  return once;
}

/** Whether the pointer has been to the left of him for a while. A finger is not looked after, and neither is anybody at night. */
function useSideOfPointer(place: HTMLElement | null, isFree: boolean): boolean {
  const [isLeft, setLeft] = useState(false);
  useEffect(() => {
    if (!place || !isFree) return setLeft(false);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wanted = false;
    const look = ({ clientX, pointerType }: PointerEvent) => {
      const box = pointerType === "mouse" ? place.getBoundingClientRect() : undefined;
      if (!box) return;
      const next = clientX < box.left;
      if (next === wanted) return;
      wanted = next;
      clearTimeout(timer);
      timer = setTimeout(setLeft, PATIENCE, next);
    };
    window.addEventListener("pointermove", look, { passive: true });
    return () => {
      window.removeEventListener("pointermove", look);
      clearTimeout(timer);
    };
  }, [place, isFree]);
  return isLeft;
}
