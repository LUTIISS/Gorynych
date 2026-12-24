import { useEffect, useId, useRef, useState } from "react";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { setSettings, useSetting, words as written, yes } from "@/state/settings";
import { text } from "@/text";
import { MicrophoneSetting } from "./microphone-setting";
import { ModelState } from "./model";
import { languages, readLanguage } from "./speech";

const options = languages.map((value) => ({ value, label: text.voice.settings.languages[value] }));

/** Everything about the voice, for the page of the settings. */
export function VoiceSettings() {
  const id = useId();
  const language = useSetting("voiceLanguage", readLanguage);
  const sends = useSetting("voiceSends", yes);
  const [names, setNames] = useKeptText("voiceWords");
  const words = text.voice.settings;
  return (
    <>
      <ModelState />
      <MicrophoneSetting />
      <div className="flex flex-col gap-1.5 md:max-w-xs">
        <p className="text-small font-medium text-soft-foreground">{words.language}</p>
        <Select
          label={words.language}
          value={language}
          options={options}
          onChange={(voiceLanguage) => void setSettings({ voiceLanguage })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-names`} className="text-small font-medium text-soft-foreground">
          {words.words}
        </label>
        <textarea
          id={`${id}-names`}
          data-kept
          rows={4}
          value={names}
          onChange={(event) => setNames(event.target.value)}
          aria-describedby={`${id}-hint`}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          className="quiet-scrollbar w-full resize-none overscroll-contain rounded-lg border bg-background px-3 py-2 text-field transition-colors duration-150 hover:border-input pointer-fine:text-small"
        />
        <p id={`${id}-hint`} className="text-small text-muted-foreground">
          {words.wordsHint}
        </p>
      </div>
      <Switch
        label={words.sends}
        hint={words.sendsHint}
        on={sends}
        onChange={(voiceSends) => void setSettings({ voiceSends })}
      />
    </>
  );
}

const PAUSE = 500;

/** A text that is kept on the Mac when the person has stopped typing. What the Mac has refused stays in the field. */
function useKeptText(name: string): [string, (text: string) => void] {
  const kept = useSetting(name, written());
  const [typed, setTyped] = useState<string>();
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; keep(): void }>(undefined);

  // Whoever leaves the page in the middle of the pause has written it all the same.
  useEffect(
    () => () => {
      clearTimeout(pending.current?.timer);
      pending.current?.keep();
    },
    [],
  );

  const type = (next: string) => {
    setTyped(next);
    clearTimeout(pending.current?.timer);
    const keep = async () => {
      pending.current = undefined;
      const isKept = await setSettings({ [name]: next });
      if (isKept) setTyped((now) => (now === next ? undefined : now));
    };
    pending.current = { timer: setTimeout(keep, PAUSE), keep };
  };
  return [typed ?? kept, type];
}
