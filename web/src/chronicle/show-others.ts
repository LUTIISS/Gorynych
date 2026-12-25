import { showNotice } from "@/state/notice";
import { canShare } from "@/papers/share";
import { text } from "@/text";
import { PRESSED } from "./thing/photos";
import type { Thing } from "./thing/thing";
import type { Told } from "./words";

const [WIDE, HIGH] = [1600, 1200] as const;
const words = text.chronicle;

/** Its face on the table, and under it the name and what it stands for. Nobody's chat, project or date is on it. */
function pictureOf(thing: Thing, { title, line }: Told): HTMLCanvasElement {
  const canvas = thing.photograph(WIDE, HIGH);
  const pen = canvas.getContext("2d")!;
  const shade = pen.createLinearGradient(0, HIGH - 330, 0, HIGH);
  shade.addColorStop(0, "#1a0d0600");
  shade.addColorStop(1, "#1a0d06d9");
  pen.fillStyle = shade;
  pen.fillRect(0, HIGH - 330, WIDE, 330);
  pen.textAlign = "center";
  pen.fillStyle = "#fff6ea";
  fitted(pen, title, 700, 72, HIGH - 118);
  pen.globalAlpha = 0.82;
  fitted(pen, line, 500, 42, HIGH - 52);
  return canvas;
}

function fitted(pen: CanvasRenderingContext2D, line: string, weight: number, size: number, y: number) {
  const faceOf = (one: number) => `${weight} ${one}px "${PRESSED}", ui-serif, Georgia, serif`;
  pen.font = faceOf(size);
  pen.font = faceOf(size * Math.min(1, (WIDE - 160) / pen.measureText(line).width));
  pen.fillText(line, WIDE / 2, y);
}

const asFile = (canvas: HTMLCanvasElement, kind: string) =>
  new Promise<Blob>((done, failed) => canvas.toBlob((blob) => (blob ? done(blob) : failed(new Error("no picture"))), kind, 0.92));

/** From a phone into another app. On the Mac into the clipboard, and where that is not allowed as a file. */
export async function showOthers(thing: Thing, told: Told): Promise<void> {
  const canvas = pictureOf(thing, told);
  const name = `${told.title}.jpg`;
  if (canShare()) {
    const file = new File([await asFile(canvas, "image/jpeg")], name, { type: "image/jpeg" });
    // The person may close the sheet again, and that is an answer as well.
    return navigator.share({ files: [file] }).catch(() => {});
  }
  try {
    // Safari wants to have the promise while the press still counts.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": asFile(canvas, "image/png") })]);
    showNotice(words.copied);
  } catch {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await asFile(canvas, "image/jpeg"));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }
}
