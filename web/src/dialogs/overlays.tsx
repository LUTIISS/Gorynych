import { useCallback, useEffect, useRef } from "react";
import { useRoute } from "wouter";
import { AddAccountDialog } from "@/dialogs/add-account";
import { ChatQuestions } from "@/dialogs/chat-questions";
import { ChatSettingsDialog } from "@/dialogs/chat-settings";
import { DeviceLinkDialog } from "@/dialogs/device-link";
import { FoldersDialog } from "@/dialogs/folders";
import { SignInDialog } from "@/dialogs/sign-in";
import { isSearchShortcut } from "@/lib/keys";
import { type OverlayName, overlayNow, useOverlay } from "@/lib/overlay";
import { SearchDialog } from "@/search/search-dialog";

/** All dialogs that have an address. Any page can open them, for example a new chat opens the sign-in. */
export function Overlays() {
  const overlay = useOverlay();
  const { name, close, open, replace } = overlay;
  const [, inPage] = useRoute("/chat/:id");
  const [, alone] = useRoute("/w/:id");
  const chat = inPage ?? alone;
  const words = useSubject(name === "search", overlay.subject);
  const keepWords = useCallback(
    (next: string) => {
      // Words are written down a moment after they were typed. The search may have been left by then, and must not return.
      if (overlayNow() === "search") replace("search", next || undefined);
    },
    [replace],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSearchShortcut(event)) return;
      event.preventDefault();
      if (name === "search") close();
      // Another dialog is open, maybe with something typed in it. It is finished first.
      else if (!document.querySelector("[role=dialog][data-state=open], [role=alertdialog][data-state=open]")) open("search");
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [name, open, close]);
  const signIn = useSubject(name === "sign-in", overlay.subject);
  const provider = useSubject(name === "add-account", overlay.subject);
  const is = (wanted: OverlayName) => name === wanted;
  return (
    <>
      <SignInDialog open={is("sign-in")} accountId={signIn} onClose={close} />
      <AddAccountDialog
        open={is("add-account")}
        provider={provider === "claude" || provider === "codex" ? provider : undefined}
        onClose={close}
        onAdded={(accountId) => overlay.replace("sign-in", accountId)}
      />
      <FoldersDialog open={is("folders")} onClose={close} />
      <DeviceLinkDialog open={is("device-link")} onClose={close} />
      <ChatSettingsDialog open={is("settings")} chatId={chat?.id} onClose={close} />
      <SearchDialog open={is("search")} words={words ?? ""} onWords={keepWords} onClose={close} />
      <ChatQuestions />
    </>
  );
}

/** What the dialog is about, kept while it fades away: by then the address has already forgotten it. */
function useSubject(open: boolean, subject: string | null): string | null {
  const kept = useRef(subject);
  useEffect(() => {
    if (open) kept.current = subject;
  }, [open, subject]);
  return open ? subject : kept.current;
}
