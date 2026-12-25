import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app";
import { Broken } from "@/components/broken";
import { watchBrought } from "@/files/brought";
import { watchFocus } from "@/lib/focus";
import { watchOpeners } from "@/lib/opener";
import { watchViewport } from "@/lib/viewport";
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
watchPage();
watchNews();
watchRings();
watchShortcuts();
watchBrought();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Broken where="app">
      <App />
    </Broken>
  </StrictMode>,
);
