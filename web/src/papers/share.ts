import { useEffect, useRef, useState } from "react";
import { savedPaperAddress } from "@/api/calls";
import { TOUCH } from "@/lib/hooks";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** On a phone a file is given to another app or put into Files. Elsewhere it is saved like any other file of a page. */
export const canShare = () => {
  if (!matchMedia(TOUCH).matches || typeof navigator.canShare !== "function") return false;
  return navigator.canShare({ files: [new File(["a"], "a.pdf", { type: "application/pdf" })] });
};

/** As the browser saves everything, under its own name. */
export function savePaper(chatId: string, path: string, name: string) {
  const link = document.createElement("a");
  link.href = savedPaperAddress(chatId, path);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}

const kinds: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  svg: "image/svg+xml",
  txt: "text/plain",
  md: "text/plain",
  csv: "text/csv",
  html: "text/html",
  mp4: "video/mp4",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  zip: "application/zip",
};

const kindOf = (name: string) => kinds[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";

/**
 * The sheet "Share" of iOS. A page may open it only right after a press, and a large file is on its way for longer than that. So
 * the file is fetched first, and when the moment has passed, the button waits for one more press.
 */
export function useShare(chatId: string, path: string, name: string) {
  const [state, setState] = useState<"idle" | "comes" | "ready">("idle");
  const file = useRef<File>(undefined);
  const asked = useRef<AbortController>(undefined);
  useEffect(() => {
    setState("idle");
    file.current = undefined;
    return () => asked.current?.abort();
  }, [path]);

  const fetchIt = async () => {
    asked.current = new AbortController();
    const answer = await fetch(savedPaperAddress(chatId, path), { signal: asked.current.signal });
    if (!answer.ok) throw new Error(text.problem.unknown(answer.status));
    return new File([await answer.blob()], name, { type: kindOf(name) });
  };
  const share = async () => {
    if (state === "comes") return;
    try {
      if (!file.current) {
        setState("comes");
        file.current = await fetchIt();
      }
      await navigator.share({ files: [file.current] });
      file.current = undefined;
      setState("idle");
    } catch (error) {
      const why = error instanceof DOMException ? error.name : "";
      // The person has closed the sheet, or this page.
      if (why === "AbortError") return void setState("idle");
      if (why === "NotAllowedError" && file.current) return void setState("ready");
      setState("idle");
      showNotice(text.papers.failed(error instanceof Error && !why ? error.message : text.problem.noConnection));
    }
  };
  return { state, share };
}
