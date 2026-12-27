import type { Mode } from "@/api/types";
import { FilesSettings } from "@/before/files-settings";
import { ModeWords } from "@/components/mode-button";
import { Switch } from "@/components/ui/switch";
import { TOUCH, useMedia } from "@/lib/hooks";
import { allModes } from "@/lib/modes";
import { MindsSettings } from "@/mind/minds-settings";
import { Choice } from "@/settings/choice";
import { Card, Line } from "@/settings/parts";
import { readMode } from "@/state/new-chat";
import { setSettings, unlessNo, useSetting } from "@/state/settings";
import { modeNames, text } from "@/text";
import { useEnter } from "@/waiting/enter";
import { joinLine, useIsJoined } from "@/waiting/joined";

/** How a chat begins, and what becomes of messages while somebody is at work. */
export function ChatsSettings() {
  const words = text.setup;
  const mode = useSetting("mode", readMode);
  const goesOn = useSetting("goOn", unlessNo);
  const isJoined = useIsJoined();
  return (
    <>
      <MindsSettings />
      <Line id="mode">
        <Choice<Mode>
          label={words.mode}
          title={words.mode}
          hint={words.modeText}
          value={mode}
          options={allModes}
          nameOf={(one) => modeNames[one]}
          onChange={(one) => void setSettings({ mode: one })}
        >
          {(one, hintId) => <ModeWords mode={one} hintId={hintId} />}
        </Choice>
      </Line>
      <Card title={words.keysSend}>
        <SaysNow />
        <Line id="together" className="px-4 py-1.5">
          <Switch label={words.lines.together} hint={words.togetherHint} on={isJoined} onChange={joinLine} />
        </Line>
      </Card>
      <Card>
        {/* An answer that breaks off together with the app is nobody's wish, so this is on until somebody does not want it */}
        <Line id="goes-on" className="px-4 py-1.5">
          <Switch label={words.goesOn} hint={words.goesOnHint} on={goesOn} onChange={(on) => void setSettings({ goOn: on ? null : false })} />
        </Line>
      </Card>
      <FilesSettings />
    </>
  );
}

/** While somebody is at work a message can go two ways. A finger has no Enter that sends: it holds the button for the other way. */
function SaysNow() {
  const { line, now, saysNow, swap } = useEnter();
  const isTouch = useMedia(TOUCH);
  const words = text.setup;
  const hint = isTouch ? words.sendsNowHint : words.enterHint(line, now);
  return (
    <Line id="enter" className="px-4 py-1.5">
      <Switch label={isTouch ? words.sendsNow : words.keysSwap} hint={hint} on={saysNow} onChange={swap} />
    </Line>
  );
}
