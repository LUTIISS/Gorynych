import { type FormEvent, type KeyboardEvent, useLayoutEffect } from "react";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import type { Answer } from "@/overview/answers";
import { MessageBox } from "@/thread/message-box";
import { usePeople } from "@/thread/people";
import { text } from "@/text";
import { useVoice } from "@/voice/use-voice";
import { VoiceBar } from "@/voice/voice-bar";
import { VoiceButton } from "@/voice/voice-button";

interface AnswerFieldProps {
  answer: Answer;
  /** Somebody has just opened it. */
  autoFocus: boolean;
  onWords(words: string): void;
  onCollect(): void;
  onSend(): void;
  onClose(): void;
}

/**
 * Under the line it is about, as the field for a note at a line of code: Enter puts the words to the others, with Command they go
 * at once, together with all that wait.
 */
export function AnswerField({ answer, autoFocus, onWords, onCollect, onSend, onClose }: AnswerFieldProps) {
  const { list, about, words, to } = answer;
  const { chat, name, person } = usePeople();
  const said = text.overview.answers;
  const isReady = words.trim() !== "";
  const collect = () => isReady && onCollect();
  const send = () => isReady && onSend();
  const voice = useVoice({
    place: `${chat.id}/answer`,
    names: chat.members.map(({ id }) => name(id)),
    onChange: onWords,
    onSubmit: collect,
  });
  // Whoever has pressed "not right" wants to write. On a phone the keyboard comes only in the same moment.
  useLayoutEffect(() => {
    if (autoFocus) document.getElementById(voice.id)?.focus({ preventScroll: true });
  }, [autoFocus, voice.id]);

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return true;
    }
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return false;
    event.preventDefault();
    send();
    return true;
  };
  const label = `${said.placeholder[list]}: ${about}`;
  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        collect();
      }}
      aria-label={label}
      // Under a finger it keeps away from the menu of the line, which reaches lower than the words.
      className="my-1 min-w-0 rounded-xl border border-input bg-background shadow-soft pointer-coarse:mt-3"
    >
      <MessageBox
        id={voice.id}
        voice={voice}
        // The first Escape closes the field, and only the next one whatever lies under it.
        data-line
        waits={!autoFocus}
        value={words}
        aria-label={label}
        placeholder={said.placeholder[list]}
        onChange={onWords}
        onSubmit={collect}
        onKey={onKey}
        autoComplete="off"
        enterKeyHint="enter"
        className="px-3 pt-2 pb-1 pointer-coarse:pt-3 pointer-coarse:pb-2"
      />
      <VoiceBar voice={voice} className="flex flex-wrap items-center gap-1 p-1.5 pt-0">
        <span className="flex min-w-0 items-center gap-1.5 ps-1.5 text-muted-foreground">
          {to.map((id) => {
            const found = person(id);
            return found ? <ProviderMark key={id} provider={found.provider} className="size-3.5" /> : null;
          })}
          <span className="sr-only">{said.whom(to.map(name))}</span>
        </span>
        <span className="ms-auto flex flex-wrap items-center justify-end gap-1">
          <VoiceButton voice={voice} />
          <Button variant="ghost" size="compact" disabled={!isReady} onClick={send}>
            {said.send}
          </Button>
          <Tip label={said.collectHint} side="top">
            <Button type="submit" variant="primary" size="compact" disabled={!isReady}>
              {said.collect[list]}
            </Button>
          </Tip>
        </span>
      </VoiceBar>
    </form>
  );
}
