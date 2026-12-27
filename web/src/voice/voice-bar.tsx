import { X } from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useSlow } from "@/lib/use-slow";
import { useStore } from "@/state/store";
import { text } from "@/text";
import type { Phase } from "./dictation";
import { Elapsed, Level } from "./level";
import { MicrophoneButton } from "./microphone-button";
import { OpenSettings } from "./open-settings";
import { listening } from "./speech";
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
  const notInHaste = useHaste(name);
  useVoiceKeys(voice);
  return (
    <div className="grid grid-cols-1 *:col-start-1">
      <span role="status" className="sr-only">
        {written === "" ? null : text.voice.written(written)}
      </span>
      {/* Over the row, so that what one presses there stays where it was. */}
      <div className="row-start-1 px-3.5 text-small md:px-4">
        <Mute isListening={name === "starting" || name === "recording"} />
      </div>
      <div inert={!isUsual} onClickCapture={notInHaste} className={cn(className, "row-start-2", !isUsual && "invisible")}>
        {children}
      </div>
      {isUsual ? null : (
        <div className={cn(className, "row-start-2 gap-2 @max-md:gap-2")}>
          <SpeakingRow voice={voice} />
        </div>
      )}
    </div>
  );
}

/** In milliseconds. */
const HASTE = 400;

/**
 * Right after a dictation. The button that sends stands where "Готово" was a moment ago, and the words are there at once: the second one of two
 * hasty presses would send what nobody has read yet. Whatever else is in the row can be pressed right away.
 */
function useHaste(name: Phase["name"]) {
  const since = useRef(Number.NEGATIVE_INFINITY);
  const before = useRef(name);
  useLayoutEffect(() => {
    if (name === "idle" && before.current === "writing") since.current = performance.now();
    before.current = name;
  }, [name]);
  return (event: MouseEvent) => {
    const sends = event.target instanceof Element && event.target.closest("[type=submit]") !== null;
    if (!sends || performance.now() - since.current > HASTE) return;
    event.preventDefault();
    event.stopPropagation();
  };
}

/** Nothing comes from the microphone. */
function Mute({ isListening }: { isListening: boolean }) {
  const { name, isMute } = useStore(listening, (now) => now);
  const words = text.voice.microphone;
  return (
    <p role="status" className="text-warning not-empty:pb-2">
      {isListening && isMute ? words.mute(name || words.title) : null}
    </p>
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
  const { name: microphone, isMute } = useStore(listening, (now) => now);
  const isLoading = useStore(dictation.draft, (now) => now.isLoading);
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
        <div className="min-w-0 flex-1 text-small text-soft-foreground">
          <p role="alert">{phase.problem}</p>
          {phase.inSettings ? <OpenSettings /> : null}
        </div>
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
      <Button
        variant="ghost"
        size="compact"
        className="-ms-1 @max-md:px-2.5"
        aria-label={words.cancel}
        title={words.cancel}
        onMouseDown={keepFocus}
        onClick={dictation.cancel}
      >
        {/* On a phone the name of the microphone needs the room of this word. */}
        <X className="@md:hidden" />
        <span className="@max-md:hidden">{words.cancel}</span>
      </Button>
      {microphone !== "" && (isRecording || (isMute && !isWriting)) ? <MicrophoneButton name={microphone} isMute={isMute} /> : null}
      {isRecording ? (
        // In a new chat the microphone was right here, and the next press at the same place ends too.
        <div onMouseDown={keepFocus} onClick={finish} className="flex min-w-20 flex-1 items-center gap-2">
          <Level />
          <Elapsed />
        </div>
      ) : null}
      <p role="status" className={isRecording ? "sr-only" : "flex min-w-0 flex-1 items-center gap-2 text-small text-muted-foreground"}>
        {isRecording ? words.recording : null}
        {isWriting || (!isRecording && isSlow && !isMute) ? (
          <>
            <span className="size-1.5 shrink-0 animate-breathe rounded-full bg-current" />
            {!isWriting ? words.starting : isLoading ? words.loading : words.writing}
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
