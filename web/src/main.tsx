import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app";
import { Broken } from "@/components/broken";
import { watchBrought } from "@/files/brought";
import { watchFocus } from "@/lib/focus";
import { watchMarking } from "@/lib/marking";
import { watchOpeners } from "@/lib/opener";
import { watchViewport } from "@/lib/viewport";
import { inApp } from "@/lib/windows";
import { watchRings } from "@/news/ring";
import { watchNews } from "@/news/watch";
import { watchLanguage } from "@/state/language";
import { watchLook } from "@/state/look";
import { watchPage } from "@/state/session";
import { watchShortcuts } from "@/state/shortcuts";
import { watchTrouble } from "@/state/trouble";
import "@/index.css";

watchTrouble();
watchViewport();
watchLook();
watchLanguage();
watchOpeners();
watchFocus();
watchMarking();
watchPage();
watchNews();
watchRings();
watchShortcuts();
watchBrought();
// Not a part of the first load: nobody goes back before anything has come.
if (inApp()) void import("@/shell/two-fingers").then(({ followTwoFingers }) => followTwoFingers()).catch(() => {});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Broken where="app">
      <App />
    </Broken>
  </StrictMode>,
);
