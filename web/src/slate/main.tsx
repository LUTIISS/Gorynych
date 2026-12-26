import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Broken } from "@/components/broken";
import { watchFocus } from "@/lib/focus";
import { watchLanguage } from "@/state/language";
import { watchLook } from "@/state/look";
import { watchShortcuts } from "@/state/shortcuts";
import { watchTrouble } from "@/state/trouble";
import "@/index.css";
import { watchTheApp } from "./app";
import { Slate } from "./slate";

/*
 * The slate that the companion on the desktop of the Mac holds out (apps/mac/src/companion/slate.rs): a small card on which one gives him a
 * task. A page of its own with only what it needs, so that it is there at once. It is begun when he is pressed, and gone some minutes
 * after that.
 */

watchTrouble();
watchLook();
watchLanguage();
watchFocus();
watchShortcuts();
watchTheApp();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Broken where="slate">
      <Slate />
    </Broken>
  </StrictMode>,
);
