import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app";
import { watchOpeners } from "@/lib/opener";
import { watchViewport } from "@/lib/viewport";
import { watchPage } from "@/state/session";
import "@/index.css";

watchViewport();
watchOpeners();
watchPage();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
