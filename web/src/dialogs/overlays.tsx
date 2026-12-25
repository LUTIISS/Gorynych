import { useCallback, useEffect, useRef } from "react";
import { useRoute } from "wouter";
import { BoundsDialog } from "@/bounds/bounds-dialog";
import { RepeatDialog } from "@/clock/repeat-dialog";
import { ReturnDialog } from "@/copies/return-dialog";
import { AddAccountDialog } from "@/dialogs/add-account";
import { ChatQuestions } from "@/dialogs/chat-questions";
import { ChatSettingsDialog } from "@/dialogs/chat-settings";
import { DeviceLinkDialog } from "@/dialogs/device-link";
import { FoldersDialog } from "@/dialogs/folders";
import { SignInDialog } from "@/dialogs/sign-in";
import { PictureViewer } from "@/files/viewer";
import { type OverlayName, overlayNow, useOverlay } from "@/lib/overlay";
import { OverviewDrawer } from "@/overview/panel";
import { PaperPreview } from "@/papers/preview";
import { PaperSheet } from "@/papers/sheet";
import { ProfileSaveDialog } from "@/profile/save-dialog";
import { ProfileTakeDialog } from "@/profile/take-dialog";
import { SearchDialog } from "@/search/search-dialog";
import { BringDialog } from "@/sessions/bring/bring-dialog";
import { SessionQuestion } from "@/sessions/question";
import { CommandDialog } from "@/sessions/to-terminal";
import { isCovered, useShortcut } from "@/state/shortcuts";
import { TaskDrawer } from "@/task/panel";
import { BroughtDialog } from "@/trust/brought-dialog";

/** All dialogs that have an address. Any page can open them, for example a new chat opens the sign-in. */
export function Overlays() {
  const overlay = useOverlay();
  const { name, close, leave, open, replace } = overlay;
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

  useShortcut("search", () => {
    if (name === "search") close();
    // Another dialog is open, maybe with something typed in it. It is finished first.
    else if (!isCovered()) open("search");
  });
  const signIn = useSubject(name === "sign-in", overlay.subject);
  const provider = useSubject(name === "add-account", overlay.subject);
  const contextOf = useSubject(name === "folders", overlay.subject);
  const picture = useSubject(name === "picture", overlay.subject);
  const session = useSubject(name === "session", overlay.subject);
  const boundsOf = useSubject(name === "bounds", overlay.subject);
  const broughtTo = useSubject(name === "brought", overlay.subject);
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
      <FoldersDialog open={is("folders")} contextOf={contextOf ?? undefined} onClose={close} />
      <DeviceLinkDialog open={is("device-link")} onClose={close} />
      <ChatSettingsDialog open={is("settings")} chatId={chat?.id} onClose={close} />
      <BoundsDialog open={is("bounds")} subject={boundsOf} onClose={close} />
      <BroughtDialog open={is("brought")} chatId={broughtTo} onClose={close} />
      <PictureViewer
        open={is("picture")}
        id={picture}
        chatId={chat?.id}
        onShow={(id) => replace("picture", id)}
        onClose={close}
      />
      <SessionQuestion open={is("session")} subject={session} onClose={close} />
      <BringDialog open={is("bring")} onClose={close} />
      <ReturnDialog open={is("return")} onClose={close} />
      <ProfileTakeDialog open={is("profile")} onClose={close} />
      <ProfileSaveDialog open={is("profile-save")} onClose={close} />
      <SearchDialog open={is("search")} words={words ?? ""} onWords={keepWords} onClose={close} onLeave={leave} />
      <OverviewDrawer />
      <PaperSheet />
      <PaperPreview />
      <TaskDrawer />
      <CommandDialog />
      <ChatQuestions />
      <RepeatDialog />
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
