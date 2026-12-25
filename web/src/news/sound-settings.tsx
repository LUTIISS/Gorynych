import { Play } from "lucide-react";
import { problemText } from "@/api/request";
import type { Sound } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { kindOf } from "@/lib/device";
import { onThisMac } from "@/lib/link";
import { readNotices } from "@/settings/notices";
import { Card, Line } from "@/settings/parts";
import { showNotice } from "@/state/notice";
import { setSettings, unlessNo, useSetting } from "@/state/settings";
import { text } from "@/text";
import { isToldOf, keyOf, sounds } from "./sounds";
import { play } from "./speaker";

/** What the news are heard as, each with a switch and a button to listen to it. */
export function SoundSettings() {
  const kind = useSetting("notices", readNotices);
  const words = text.news.sounds;
  const where = onThisMac() ? words.onMac : words.closed[kindOf(navigator)];
  return (
    <Line id="sounds">
      <Card title={words.title} below={`${words.once} ${where}`}>
        {sounds.map((sound) => (
          <Row key={sound} sound={sound} isTold={isToldOf(sound, kind)} />
        ))}
      </Card>
    </Line>
  );
}

function Row({ sound, isTold }: { sound: Sound; isTold: boolean }) {
  const isOn = useSetting(keyOf[sound], unlessNo);
  const words = text.news.sounds;
  const listen = () => play(sound).catch((error: unknown) => showNotice(text.news.failed(problemText(error))));
  return (
    <div className="flex items-center gap-2 py-1 ps-2 pe-4">
      <Button variant="ghost" size="icon" aria-label={words.listen(words.names[sound])} onClick={() => void listen()}>
        <Play />
      </Button>
      <Switch
        label={words.names[sound]}
        hint={words.hints[sound]}
        on={isOn && isTold}
        disabled={!isTold}
        onChange={(on) => void setSettings({ [keyOf[sound]]: on ? null : false })}
      />
    </div>
  );
}
