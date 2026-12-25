import { Check, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { MessageBox } from "@/thread/message-box";
import { text } from "@/text";
import { keepWords, tellEditing } from "./actions";
import { type Editing, edit, stopEditing } from "./editing";

/** The Mac forgets it after a minute. */
const AGAIN = 30_000;
/** Whoever has not touched it for so long has gone away, and then the message goes as it was. */
const THINKS = 150_000;

interface LineEditorProps {
  chatId: string;
  editing: Editing;
  /** It may be empty when something stands beside the words. */
  hasFiles: boolean;
  onDone(): void;
}

/** The message is changed where it stands. Nothing goes past it meanwhile, on any device. */
export function LineEditor({ chatId, editing, hasFiles, onDone }: LineEditorProps) {
  const { id, words, was } = editing;
  const field = useId();
  const touched = useRef(Date.now());
  const isKept = useRef(false);

  useEffect(() => {
    const box = document.getElementById(field) as HTMLTextAreaElement | null;
    box?.focus();
    box?.setSelectionRange(box.value.length, box.value.length);
  }, [field]);

  useEffect(() => {
    const tell = () => {
      if (Date.now() - touched.current < THINKS) tellEditing(id, true);
    };
    tell();
    const timer = setInterval(tell, AGAIN);
    return () => {
      clearInterval(timer);
      if (!isKept.current) tellEditing(id, false);
    };
  }, [id]);

  const leave = () => {
    stopEditing(chatId);
    onDone();
  };
  const isEmpty = words.trim() === "" && !hasFiles;
  const keep = async () => {
    if (isEmpty) return;
    if (words.trim() === was.trim()) return leave();
    isKept.current = await keepWords(chatId, id, words.trim());
    if (isKept.current) leave();
  };

  return (
    <div className="flex min-w-0 flex-1 items-end gap-0.5">
      <div className="my-0.5 flex min-w-0 flex-1 rounded-md border bg-card focus-within:border-input pointer-coarse:my-0">
        <MessageBox
          id={field}
          name="waiting"
          aria-label={text.line.editor}
          value={words}
          waits
          onChange={(next) => {
            touched.current = Date.now();
            edit(chatId, { id, was, words: next });
          }}
          onKey={(event) => {
            if (event.key !== "Escape") return false;
            event.preventDefault();
            event.stopPropagation();
            leave();
            return true;
          }}
          onSubmit={() => void keep()}
          enterKeyHint="done"
          autoComplete="off"
          className="max-h-32 px-2 py-1.5 pointer-coarse:py-2.5 pointer-fine:text-small"
        />
      </div>
      <Button
        variant="ghost"
        size="icon"
        disabled={isEmpty}
        onClick={() => void keep()}
        aria-label={text.line.save}
        title={text.line.save}
        className="[&_svg]:size-4"
      >
        <Check />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={leave}
        aria-label={text.line.leaveIt}
        title={text.line.leaveIt}
        className="text-muted-foreground [&_svg]:size-4"
      >
        <X />
      </Button>
    </div>
  );
}
