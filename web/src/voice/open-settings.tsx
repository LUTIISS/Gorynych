import { openMicrophoneSettings } from "@/api/calls";
import { problemText } from "@/api/request";
import { Button } from "@/components/ui/button";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** Leads to the place in the settings of macOS where the microphone is allowed. Only the app can open it. */
export function OpenSettings() {
  const open = async () => {
    try {
      await openMicrophoneSettings();
    } catch (error) {
      showNotice(problemText(error));
    }
  };
  return (
    <Button
      variant="ghost"
      size="compact"
      className="-ms-3"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => void open()}
    >
      {text.voice.microphone.openSettings}
    </Button>
  );
}
