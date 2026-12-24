import { Paperclip } from "lucide-react";
import { type MouseEvent, useRef } from "react";
import { Button } from "@/components/ui/button";
import { text } from "@/text";
import type { Offered } from "./offer";

/** The field keeps the focus, and with it the keyboard on the screen. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/** Opens the panel of the Mac, and on a phone its own menu: photos, the camera, files. */
export function ClipButton({ onFiles }: { onFiles(offered: Offered): void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="rounded-full"
        aria-label={text.files.add}
        title={text.files.add}
        onMouseDown={keepFocus}
        onClick={() => input.current?.click()}
      >
        <Paperclip />
      </Button>
      {/* Without `accept`, or a phone would leave a part of its menu out */}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={({ target }) => {
          onFiles({ files: [...(target.files ?? [])] });
          // The same file may be wanted again, and that would be no change.
          target.value = "";
        }}
      />
    </>
  );
}
