import { Download, Printer } from "lucide-react";
import { useId, useState } from "react";
import { printPage } from "@/api/calls";
import { problemText } from "@/api/request";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { TickSign } from "@/components/ui/tick";
import { Printed } from "@/entrance/printed";
import { isInstalled } from "@/lib/device";
import { inApp } from "@/lib/windows";
import { showNotice } from "@/state/notice";
import { outside } from "@/state/outside";
import { text } from "@/text";

/** Everything that somebody needs who finds this in a drawer a year later. Not the password, and not whose it is. */
function inWords(codes: string[]): string {
  const words = text.entrance.paper;
  const way = outside.get();
  const address = way && "address" in way && way.address ? way.address : words.yourAddress;
  return `${words.head}\n\n${words.how(address)}\n\n${codes.join("\n")}\n`;
}

function save(words: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([words], { type: "text/plain;charset=utf-8" }));
  link.download = text.entrance.paper.file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** In a window of the app a page cannot ask for the printer, so the app does it. */
async function print() {
  if (!inApp()) return window.print();
  try {
    await printPage();
  } catch (error) {
    showNotice(problemText(error));
  }
}

interface CodesOnPaperProps {
  codes: string[];
  isKept: boolean;
  onKept(isKept: boolean): void;
  /** The person was about to close it without having them. */
  warns: boolean;
  onClose(): void;
}

/** The codes are seen here and never again: the Mac itself has only their prints. */
export function CodesOnPaper({ codes, isKept, onKept, warns, onClose }: CodesOnPaperProps) {
  const words = text.entrance.paper;
  const [whole] = useState(() => inWords(codes));
  const tick = useId();
  return (
    <div className="flex flex-col gap-4">
      <p className="text-soft-foreground">{words.text}</p>
      <ol aria-label={words.head} className="grid justify-center gap-x-8 gap-y-1.5 rounded-xl border bg-sunken px-4 py-3.5 font-mono sm:grid-cols-2">
        {codes.map((code) => (
          <li key={code} className="whitespace-nowrap select-all">
            {code}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2 max-sm:flex-col">
        <CopyButton value={whole} label={words.copy} worded />
        <Button onClick={() => save(whole)}>
          <Download />
          {words.save}
        </Button>
        {/* An app on the Home Screen of a phone has no printer */}
        {isInstalled() ? null : (
          <Button onClick={() => void print()}>
            <Printer />
            {words.print}
          </Button>
        )}
      </div>
      <p className="text-small text-pretty text-muted-foreground">{words.apart}</p>
      <label htmlFor={tick} className="relative -mx-2 flex min-h-control cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-hover">
        <input id={tick} type="checkbox" checked={isKept} onChange={(event) => onKept(event.target.checked)} className="peer sr-only" />
        <span className="flex rounded-sm peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">
          <TickSign on={isKept} />
        </span>
        {words.kept}
      </label>
      {warns && !isKept ? (
        <p role="alert" className="text-small text-pretty text-warning">
          {words.notKept}
        </p>
      ) : null}
      <Button variant={isKept ? "primary" : "secondary"} className="self-start max-sm:w-full" aria-disabled={!isKept && !warns} onClick={onClose}>
        {warns && !isKept ? words.closeAnyway : words.close}
      </Button>
      <Printed>
        <pre className="font-mono text-body whitespace-pre-wrap">{whole}</pre>
      </Printed>
    </div>
  );
}
