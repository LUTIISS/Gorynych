import { X } from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useSlow } from "@/lib/use-slow";
import { text } from "@/text";
import { Elapsed, Level } from "./level";
import type { Voice } from "./use-voice";

interface VoiceBarProps {
  voice: Voice;
  /** The usual row under the field. */
  children: ReactNode;
  className: string;
}

/**
 * The row under the field. While one speaks and while the Mac writes down, it is about that. The usual one stays below,
 * unseen: so nothing changes its height, and everything in it is as it was when it comes back.
 */
export function VoiceBar({ voice, children, className }: VoiceBarProps) {
  const { written, phase: { name } } = voice;
  const isUsual = name === "idle" || name === "silent";
  useVoiceKeys(voice);
  return (
    <div className="grid grid-cols-1 *:col-start-1 *:row-start-1">
      <span role="status" className="sr-only">
        {written === "" ? null : text.voice.written(written)}
      </span>
      <div inert={!isUsual} className={cn(className, !isUsual && "invisible")}>
        {children}
      </div>
      {isUsual ? null : (
        <div className={cn(className, "gap-2 @max-md:gap-2")}>
          <SpeakingRow voice={voice} />
        </div>
      )}
    </div>
  );
}

/** The field keeps the focus, whatever is pressed under it. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/**
 * What throws the recording away stands at the left, and what goes on at the right. The hand is still where it has pressed
 * the microphone or "Готово", and a second press there must not cost what was said.
 */
function SpeakingRow({ voice: { dictation, phase } }: { voice: Voice }) {
  const isSlow = useSlow(phase.name === "starting");
  const words = text.voice;
  const finish = () => void dictation.finish();

  if (phase.name === "problem") {
    return (
      <>
        <Button
          variant="ghost"
          size="icon"
          className="[&_svg]:size-4"
          aria-label={words.discard}
          title={words.discard}
          onMouseDown={keepFocus}
          onClick={dictation.cancel}
        >
          <X />
        </Button>
        <p role="alert" className="min-w-0 flex-1 text-small text-soft-foreground">
          {phase.problem}
        </p>
        <Button onMouseDown={keepFocus} onClick={() => void dictation.again()}>
          {words.again}
        </Button>
      </>
    );
  }
  const isWriting = phase.name === "writing";
  const isRecording = phase.name === "recording";
  return (
    <>
      <Button variant="ghost" size="compact" className="-ms-1" onMouseDown={keepFocus} onClick={dictation.cancel}>
        {words.cancel}
      </Button>
      {isRecording ? (
        // In a new chat the microphone was right here, and the next press at the same place ends too.
        <div onMouseDown={keepFocus} onClick={finish} className="flex min-w-0 flex-1 items-center gap-2">
          <Level />
          <Elapsed />
        </div>
      ) : null}
      <p role="status" className={isRecording ? "sr-only" : "flex min-w-0 flex-1 items-center gap-2 text-small text-muted-foreground"}>
        {isRecording ? words.recording : null}
        {isWriting || (!isRecording && isSlow) ? (
          <>
            <span className="size-1.5 shrink-0 animate-breathe rounded-full bg-current" />
            {isWriting ? words.writing : words.starting}
          </>
        ) : null}
      </p>
      {isWriting ? null : (
        <Button variant="primary" disabled={!isRecording} onMouseDown={keepFocus} onClick={finish}>
          {words.done}
        </Button>
      )}
    </>
  );
}

const isOpen = "[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open]";

/** Enter ends, Escape throws away. Only while something is going on, and only when the keyboard is not at something else. */
function useVoiceKeys({ id, dictation, phase: { name } }: Voice) {
  const isGoingOn = name === "starting" || name === "recording" || name === "writing";
  const latest = useRef(dictation);
  useEffect(() => {
    latest.current = dictation;
  }, [dictation]);
  useEffect(() => {
    if (!isGoingOn) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const { key, target, shiftKey, altKey, isComposing } = event;
      const isHere = target === document.body || (target as Element).id === id;
      const isEnter = key === "Enter" && !shiftKey && !altKey && isHere;
      if (isComposing || !(isEnter || key === "Escape") || document.querySelector(isOpen)) return;
      // Before the field hears of it: there Enter would send the message.
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (key === "Escape") latest.current.cancel();
      else void latest.current.finish();
    };
    document.addEventListener("keydown", onKeyDown, { capture: true });
    return () => document.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [id, isGoingOn]);
}
