import { type MouseEvent, useEffect, useRef } from "react";
import { useOverlay } from "@/lib/overlay";
import { subjectOf, urlOf } from "./place";

/** The address of the task that is read right now. */
export function useTaskHere(): string | undefined {
  const { name, subject } = useOverlay();
  return name === "task" && subject ? urlOf(subject) : undefined;
}

/**
 * For a link to a task: it leads to GitHub, and the browser does with it whatever it does with a link, in a tab of its own or in a
 * menu. Only a plain press opens the task here instead.
 */
export function useOpenTask() {
  const { name, open, replace } = useOverlay();
  return (url: string) => ({
    href: url,
    target: "_blank",
    rel: "noreferrer",
    onClick(event: MouseEvent) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      // From one to the next, and a step back leads out of all of them.
      (name === "task" ? replace : open)("task", subjectOf(url));
    },
  });
}

/** For the card of a task: when it is read, the columns make room for it, and its card stays in sight. */
export function useStaysSeen<E extends Element>(isOpen: boolean) {
  const card = useRef<E>(null);
  useEffect(() => {
    if (isOpen) card.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [isOpen]);
  return card;
}
