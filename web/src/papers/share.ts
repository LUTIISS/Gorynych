import { useEffect, useRef, useState } from "react";
import { savedPaperAddress } from "@/api/calls";
import type { Sight } from "@/api/types";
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

/** A file up to this size is on its way for a moment only, so it comes before anybody has asked for it. */
const EARLY = 10_000_000;
/** Whoever has looked at it for so long may want to pass it on. While one leafs through a folder nothing is fetched. */
const LOOKS = 700;

interface Coming {
  file: Promise<File>;
  /** In percent. */
  part: number;
}

/**
 * The sheet "Share" of iOS. A page may open it only right after a press, and over a weak line a file is on its way for longer than that. So
 * it is fetched while the person still looks at it. When it is not there yet, the button says how much of it is, and waits for one more
 * press when that moment has passed.
 */
export function useShare(chatId: string, path: string, name: string, sight: Pick<Sight, "size" | "version"> | undefined) {
  const [state, setState] = useState<"idle" | "comes" | "ready">("idle");
  const [part, setPart] = useState(0);
  const coming = useRef<Coming>(undefined);
  const asked = useRef<AbortController>(undefined);
  const { size = 0, version } = sight ?? {};

  const begin = (): Coming => {
    asked.current = new AbortController();
    const one: Coming = { file: fetchFile(savedPaperAddress(chatId, path), name, size, asked.current.signal, (part) => {
      one.part = part;
      if (coming.current === one) setPart(part);
    }), part: 0 };
    coming.current = one;
    setPart(0);
    one.file.catch(() => {
      // The next press begins anew.
      if (coming.current === one) coming.current = undefined;
    });
    return one;
  };

  useEffect(() => {
    setState("idle");
    if (version === undefined) return;
    const timer = size > 0 && size <= EARLY && canShare() ? setTimeout(() => coming.current ?? begin(), LOOKS) : undefined;
    return () => {
      clearTimeout(timer);
      asked.current?.abort();
      coming.current = undefined;
    };
  }, [chatId, path, version]);

  const share = async () => {
    if (state === "comes") return;
    let file: File | undefined;
    try {
      const { file: whole, part } = coming.current ?? begin();
      if (part < 100) setState("comes");
      file = await whole;
      await navigator.share({ files: [file] });
      setState("idle");
    } catch (error) {
      const why = error instanceof DOMException ? error.name : "";
      // The person has closed the sheet, or this page.
      if (why === "AbortError") return void setState("idle");
      if (why === "NotAllowedError" && file) return void setState("ready");
      setState("idle");
      // A line that breaks is a `TypeError`, in words of the browser.
      const isSaid = error instanceof Error && !why && !(error instanceof TypeError);
      showNotice(text.papers.failed(isSaid ? error.message : text.problem.noConnection));
    }
  };
  return { state, part, share };
}

/** `size`: as it is known already. What comes may be packed, and then nobody says before how much it is. */
async function fetchFile(address: string, name: string, size: number, signal: AbortSignal, onPart: (part: number) => void): Promise<File> {
  const answer = await fetch(address, { signal });
  if (!answer.ok) throw new Error(text.problem.unknown(answer.status));
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  let [there, told] = [0, 0];
  const reader = answer.body!.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    pieces.push(next.value);
    there += next.value.length;
    const part = Math.min(99, Math.floor((there / Math.max(size, 1)) * 100));
    if (part > told) onPart((told = part));
  }
  onPart(100);
  return new File(pieces, name, { type: kindOf(name) });
}
