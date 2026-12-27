import { useCallback } from "react";
import { useLocation, useSearchParams } from "wouter";

/** Dialogs live in the address, so a reload in the middle of a sign-in comes back to the same place. */
export type OverlayName =
  | "settings"
  | "bounds"
  | "brought"
  | "sign-in"
  | "add-account"
  | "folders"
  | "device-link"
  | "password"
  | "password-gone"
  | "codes"
  | "search"
  | "overview"
  | "picture"
  | "paper"
  | "papers"
  | "session"
  | "bring"
  | "return"
  | "profile"
  | "profile-save"
  | "new-skill"
  | "task"
  | "deed"
  | "files-back"
  | "fall"
  | "fresh";

interface Overlay {
  name: OverlayName | null;
  /** What it is about, for example the id of an account. */
  subject: string | null;
  open(name: OverlayName, subject?: string): void;
  /** One dialog leads to another: "back" then closes both. */
  replace(name: OverlayName, subject?: string): void;
  close(): void;
  /** Closes, and does something once the page under it is the page again. */
  leave(then: () => void): void;
}

interface HistoryState {
  overlay?: boolean;
}

export function useOverlay(): Overlay {
  const [path, navigate] = useLocation();
  const [params] = useSearchParams();

  const show = useCallback(
    (name: OverlayName, subject: string | undefined, replace: boolean) => {
      const next = new URLSearchParams(window.location.search);
      next.set("open", name);
      if (subject === undefined) next.delete("for");
      else next.set("for", subject);
      const state: HistoryState = { overlay: replace ? isPushed() : true };
      // On the page that is open at that moment: whoever asks may have been on another one when they began.
      navigate(`${window.location.pathname}?${next}`, { replace, state });
    },
    [navigate],
  );

  const close = useCallback(() => {
    if (isPushed()) {
      window.history.back();
      return;
    }
    const next = new URLSearchParams(window.location.search);
    next.delete("open");
    next.delete("for");
    navigate(next.size > 0 ? `${path}?${next}` : path, { replace: true });
  }, [navigate, path]);

  const leave = useCallback(
    (then: () => void) => {
      // A step back takes a moment, and whatever goes to another page meanwhile would be undone by it.
      if (isPushed()) window.addEventListener("popstate", () => setTimeout(then), { once: true });
      else setTimeout(then);
      close();
    },
    [close],
  );

  return {
    name: params.get("open") as OverlayName | null,
    subject: params.get("for"),
    open: useCallback((name, subject) => show(name, subject, false), [show]),
    replace: useCallback((name, subject) => show(name, subject, true), [show]),
    close,
    leave,
  };
}

/** What the address says at this very moment. */
export const overlayNow = () => new URLSearchParams(window.location.search).get("open") as OverlayName | null;

/** The dialog was opened by a step in the history, so closing it is a step back. */
function isPushed(): boolean {
  return (window.history.state as HistoryState | null)?.overlay === true;
}
