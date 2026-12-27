import { useCallback, useEffect, useRef } from "react";
import { useRoute } from "wouter";
import { wish } from "@/clock/wish";
import { askWhatIsLost } from "@/entrance/guest";
import { knock } from "@/entrance/knock";
import { later, Once } from "@/lib/later";
import { type OverlayName, overlayNow, useOverlay } from "@/lib/overlay";
import { pointed } from "@/papers/pointed";
import { PaperSheet } from "@/papers/sheet";
import { SearchDialog } from "@/search/search-frame";
import { wanted } from "@/sessions/to-terminal";
import { asked } from "@/state/chat-actions";
import { isCovered, useShortcut } from "@/state/shortcuts";
import { useStore } from "@/state/store";

const FoldersDialog = later(() => import("@/later/places").then((file) => file.FoldersDialog));
const ChatSettingsDialog = later(() => import("@/later/chat").then((file) => file.ChatSettingsDialog));
const ChatQuestions = later(() => import("@/later/places").then((file) => file.ChatQuestions));
const PaperPreview = later(() => import("@/later/chat").then((file) => file.PaperPreview));
const OverviewDrawer = later(() => import("@/later/chat").then((file) => file.OverviewDrawer));
const PictureViewer = later(() => import("@/later/files").then((file) => file.PictureViewer));
const SignInDialog = later(() => import("@/later/places").then((file) => file.SignInDialog));
const AddAccountDialog = later(() => import("@/later/places").then((file) => file.AddAccountDialog));
const DeviceLinkDialog = later(() => import("@/later/places").then((file) => file.DeviceLinkDialog));
const EntranceDialog = later(() => import("@/later/places").then((file) => file.EntranceDialog));
const LetIn = later(() => import("@/later/places").then((file) => file.LetIn));
const WhatIsLost = later(() => import("@/later/places").then((file) => file.WhatIsLost));
const RepeatDialog = later(() => import("@/later/chat").then((file) => file.RepeatDialog));
const CommandDialog = later(() => import("@/later/places").then((file) => file.CommandDialog));
const SessionQuestion = later(() => import("@/later/places").then((file) => file.SessionQuestion));
const BringDialog = later(() => import("@/later/places").then((file) => file.BringDialog));
const ReturnDialog = later(() => import("@/later/places").then((file) => file.ReturnDialog));
const BoundsDialog = later(() => import("@/later/places").then((file) => file.BoundsDialog));
const BroughtDialog = later(() => import("@/later/chat").then((file) => file.BroughtDialog));
const ProfileTakeDialog = later(() => import("@/later/places").then((file) => file.ProfileTakeDialog));
const ProfileSaveDialog = later(() => import("@/later/places").then((file) => file.ProfileSaveDialog));
const FilesBackDialog = later(() => import("@/later/chat").then((file) => file.FilesBackDialog));
const FallDialog = later(() => import("@/later/places").then((file) => file.FallDialog));
const FreshDialog = later(() => import("@/later/places").then((file) => file.FreshDialog));
const TaskDrawer = later(() => import("@/later/places").then((file) => file.TaskDrawer));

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
  const filesOf = useSubject(name === "files-back", overlay.subject);
  const fall = useSubject(name === "fall", overlay.subject);
  const before = useSubject(name === "fresh", overlay.subject);
  const is = (one: OverlayName) => name === one;
  // These are opened from anywhere, without an address.
  const isPointed = useStore(pointed, (now) => now !== null);
  const hasCommand = useStore(wanted, (now) => now !== undefined);
  const isAsked = useStore(asked, (now) => now !== null);
  const isWished = useStore(wish, (now) => now !== null);
  const isKnocked = useStore(knock, (now) => now !== null);
  const isLost = useStore(askWhatIsLost, (now) => now);
  const ofTheEntrance = (["password", "password-gone", "codes"] as const).find((one) => one === name);
  return (
    <>
      <Once when={is("sign-in")}>
        <SignInDialog open={is("sign-in")} accountId={signIn} onClose={close} />
      </Once>
      <Once when={is("add-account")}>
        <AddAccountDialog
          open={is("add-account")}
          provider={provider === "claude" || provider === "codex" ? provider : undefined}
          onClose={close}
          onAdded={(accountId) => overlay.replace("sign-in", accountId)}
        />
      </Once>
      <Once when={is("folders")}>
        <FoldersDialog open={is("folders")} contextOf={contextOf ?? undefined} onClose={close} />
      </Once>
      <Once when={is("device-link")}>
        <DeviceLinkDialog open={is("device-link")} onClose={close} />
      </Once>
      <Once when={ofTheEntrance !== undefined}>
        <EntranceDialog what={ofTheEntrance} onClose={close} />
      </Once>
      <Once when={is("settings")}>
        <ChatSettingsDialog open={is("settings")} chatId={chat?.id} onClose={close} />
      </Once>
      <Once when={is("bounds")}>
        <BoundsDialog open={is("bounds")} subject={boundsOf} onClose={close} />
      </Once>
      <Once when={is("brought")}>
        <BroughtDialog open={is("brought")} chatId={broughtTo} onClose={close} />
      </Once>
      <Once when={is("files-back")}>
        <FilesBackDialog open={is("files-back")} chatId={chat?.id} seq={Number(filesOf)} onClose={close} />
      </Once>
      <Once when={is("fall")}>
        <FallDialog open={is("fall")} at={fall} onClose={close} />
      </Once>
      <Once when={is("fresh")}>
        <FreshDialog open={is("fresh")} seen={before} onClose={close} />
      </Once>
      <Once when={is("picture")}>
        <PictureViewer
          open={is("picture")}
          id={picture}
          chatId={chat?.id}
          onShow={(id) => replace("picture", id)}
          onClose={close}
        />
      </Once>
      <Once when={is("session")}>
        <SessionQuestion open={is("session")} subject={session} onClose={close} />
      </Once>
      <Once when={is("bring")}>
        <BringDialog open={is("bring")} onClose={close} />
      </Once>
      <Once when={is("return")}>
        <ReturnDialog open={is("return")} onClose={close} />
      </Once>
      <Once when={is("profile")}>
        <ProfileTakeDialog open={is("profile")} onClose={close} />
      </Once>
      <Once when={is("profile-save")}>
        <ProfileSaveDialog open={is("profile-save")} onClose={close} />
      </Once>
      <Once when={is("search")}>
        <SearchDialog open={is("search")} words={words ?? ""} onWords={keepWords} onClose={close} onLeave={leave} />
      </Once>
      <Once when={is("overview")}>
        <OverviewDrawer />
      </Once>
      <PaperSheet />
      <Once when={isPointed}>
        <PaperPreview />
      </Once>
      <Once when={is("task")}>
        <TaskDrawer />
      </Once>
      <Once when={hasCommand}>
        <CommandDialog />
      </Once>
      <Once when={isAsked}>
        <ChatQuestions />
      </Once>
      <Once when={isWished}>
        <RepeatDialog />
      </Once>
      <Once when={isLost}>
        <WhatIsLost />
      </Once>
      {/* Over all the others: somebody stands at the door and waits */}
      <Once when={isKnocked}>
        <LetIn />
      </Once>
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
