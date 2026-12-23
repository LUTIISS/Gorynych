import { useEffect, useRef } from "react";
import { useRoute } from "wouter";
import type { Provider } from "@/api/types";
import { AddAccountDialog } from "@/dialogs/add-account";
import { ChatSettingsDialog } from "@/dialogs/chat-settings";
import { DeviceLinkDialog } from "@/dialogs/device-link";
import { FoldersDialog } from "@/dialogs/folders";
import { SignInDialog } from "@/dialogs/sign-in";
import { type OverlayName, useOverlay } from "@/lib/overlay";

/** All dialogs that have an address. Any page can open them, for example a new chat opens the sign-in. */
export function Overlays() {
  const overlay = useOverlay();
  const { name, close } = overlay;
  const [, chat] = useRoute("/chat/:id");
  const signIn = useSubject(name === "sign-in", overlay.subject);
  const provider = useSubject(name === "add-account", overlay.subject);
  const is = (wanted: OverlayName) => name === wanted;
  return (
    <>
      <SignInDialog open={is("sign-in")} accountId={signIn} onClose={close} />
      <AddAccountDialog
        open={is("add-account")}
        provider={provider === "codex" ? "codex" : ("claude" satisfies Provider)}
        onClose={close}
        onAdded={(accountId) => overlay.replace("sign-in", accountId)}
      />
      <FoldersDialog open={is("folders")} onClose={close} />
      <DeviceLinkDialog open={is("device-link")} onClose={close} />
      <ChatSettingsDialog open={is("settings")} chatId={chat?.id} onClose={close} />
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
