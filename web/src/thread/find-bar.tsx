import { ChevronDown, ChevronUp, type LucideIcon, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/cn";
import { useConversation } from "@/search/use-found";
import { text } from "@/text";

/** How a place in the chat is gone to, by the address: for the words, and at this moment, so that one can be asked for twice. */
export interface Jump {
  words: string;
  time: number;
  /** The focus is at something else, like the field for the next words, and stays there. */
  stays?: boolean;
}

interface FindBarProps {
  chatId: string;
  /** What was selected in the chat. */
  begins: string;
  /** Another one means that the keys for it were pressed once more. */
  turn: number;
  onClose(): void;
}

/**
 * Leads to every message of this chat with the words, from the newest up. The Mac looks for them: of a long chat the page has
 * only a part. Where it leads stands in the address, like what the search in all chats has found.
 */
export function FindBar({ chatId, begins, turn, onClose }: FindBarProps) {
  const [words, setWords] = useState(begins);
  const [place, setPlace] = useState(0);
  const { found, looking, tooShort, problem, again } = useConversation(words, chatId);
  const [path, navigate] = useLocation();
  const field = useId();
  const hits = found?.hits ?? [];

  const go = (to: number) => {
    const hit = hits[to];
    if (!hit) return;
    setPlace(to);
    const jump: Jump = { words: words.trim(), time: Date.now(), stays: true };
    navigate(`${path}?at=${hit.seq}`, { replace: true, state: { ...window.history.state, jump } });
  };
  const step = (by: 1 | -1) => go((place + by + hits.length) % hits.length);

  // The newest is the nearest one, and it is there while one still types.
  const latest = useRef(go);
  useLayoutEffect(() => {
    latest.current = go;
  });
  useEffect(() => {
    if (found) latest.current(0);
  }, [found]);
  useEffect(() => {
    const input = document.getElementById(field) as HTMLInputElement;
    input.focus({ preventScroll: true });
    input.select();
  }, [field, turn]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const by = { Enter: event.shiftKey ? -1 : 1, ArrowUp: 1, ArrowDown: -1 }[event.key] as 1 | -1 | undefined;
    if (by === undefined && event.key !== "Escape") return;
    event.preventDefault();
    if (by === undefined) onClose();
    else if (problem !== undefined) again();
    else step(by);
  };

  const said = () => {
    if (problem !== undefined) return text.find.failed;
    if (tooShort || words.trim() === "" || !found) return null;
    if (hits.length > 0) return text.find.place(place + 1, hits.length, found.more);
    return looking ? null : text.find.none;
  };
  return (
    <div
      role="search"
      aria-label={text.find.title}
      className="flex shrink-0 items-center gap-1 border-b bg-card py-1.5 ps-3 pe-1.5 md:justify-end md:pe-4"
    >
      <SearchField
        id={field}
        label={text.find.title}
        value={words}
        onChange={setWords}
        onKeyDown={onKeyDown}
        className="min-w-0 flex-1 md:max-w-80"
      />
      <p role="status" className={cn("shrink-0 px-1.5 text-small text-muted-foreground tabular-nums", problem && "text-danger")}>
        {said()}
      </p>
      <Press icon={ChevronUp} label={text.find.older} isIdle={hits.length === 0} onPress={() => step(1)} />
      <Press icon={ChevronDown} label={text.find.newer} isIdle={hits.length === 0} onPress={() => step(-1)} />
      <Press icon={X} label={text.common.close} onPress={onClose} />
    </div>
  );
}

function Press({ icon: Icon, label, isIdle, onPress }: { icon: LucideIcon; label: string; isIdle?: boolean; onPress(): void }) {
  return (
    <Button variant="ghost" size="icon" disabled={isIdle} onClick={onPress} aria-label={label} title={label}>
      <Icon />
    </Button>
  );
}
