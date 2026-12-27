import { Mic } from "lucide-react";
import { useEffect, useState } from "react";
import { Select } from "@/components/ui/select";
import { Setting } from "@/settings/parts";
import { text } from "@/text";
import type { Why } from "./dictation";
import { letGo, lookAround, openMicrophone, wantMicrophone } from "./microphones";
import { OpenSettings } from "./open-settings";
import { canRecord } from "./recorder";
import { whyNot } from "./speech";
import { useMicrophones } from "./use-microphones";

/** The list does not take an empty value, and no microphone has a line break in its name. */
const SYSTEM = "\n";

/** A row for the page of the voice: the same choice as in the bar while one speaks. It is about this very device. */
export function MicrophoneSetting() {
  const { wanted, choices, areNamed } = useMicrophones();
  const [isOpen, setOpen] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Why>();
  const words = text.voice.microphone;
  // Where they are told without a microphone being on, nobody has to press anything for the names.
  useEffect(() => {
    if (canRecord()) void lookAround();
  }, []);

  if (!canRecord()) return null;

  const change = (isOpen: boolean) => {
    setOpen(isOpen);
    if (isOpen) void lookAround();
  };

  /** WebKit names them only once one of them was on, and other browsers when they are always allowed to. */
  const show = async () => {
    setBusy(true);
    setRefused(undefined);
    try {
      letGo(await openMicrophone(""));
      await lookAround();
      setOpen(true);
    } catch (error) {
      setRefused(whyNot(error));
    }
    setBusy(false);
  };

  const isAway = choices.some((one) => one.isAway);
  return (
    <Setting id="microphone" label={words.title} hint={isAway ? words.awayText(wanted) : undefined}>
      <div className="flex flex-col gap-1.5 md:w-56">
        <Select
          label={words.title}
          value={wanted || SYSTEM}
          options={choices.map(({ name, label, isAway }) => ({ value: name || SYSTEM, label, hint: isAway ? words.away : undefined }))}
          onChange={(next) => void wantMicrophone(next === SYSTEM ? "" : next)}
          open={isOpen}
          onOpenChange={change}
          disabled={isBusy}
          action={areNamed ? undefined : { label: words.show, icon: Mic, run: () => void show() }}
        />
        {refused ? (
          <div className="flex flex-col items-start gap-1 text-small">
            <p role="alert" className="text-danger">
              {refused.problem}
            </p>
            {refused.inSettings ? <OpenSettings /> : null}
          </div>
        ) : null}
      </div>
    </Setting>
  );
}
