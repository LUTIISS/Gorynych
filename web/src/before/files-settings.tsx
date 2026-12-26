import { useEffect, useState } from "react";
import { forgetFilesBefore, sizeOfFilesBefore } from "@/api/calls";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { sizeText } from "@/lib/size";
import { Card, Line } from "@/settings/parts";
import { showNotice } from "@/state/notice";
import { setSettings, unlessNo, useSetting } from "@/state/settings";
import { text } from "@/text";

/** Whether files are remembered before each message, how much room that takes, and a way to have none of it. */
export function FilesSettings() {
  const words = text.before.settings;
  const isOn = useSetting("filesBack", unlessNo);
  const [bytes, setBytes] = useState<number>();
  const [isAsked, setAsked] = useState(false);
  const measure = () => sizeOfFilesBefore().then(({ bytes }) => setBytes(bytes), () => {});
  useEffect(() => void measure(), []);
  const erase = async () => {
    await forgetFilesBefore();
    await measure();
    showNotice(isOn ? words.forgotten : words.gone);
  };
  return (
    <Card title={words.title}>
      <Line id="files" className="px-4 py-1.5">
        <Switch
          label={words.keep}
          hint={isOn ? words.keepHint : words.offHint}
          on={isOn}
          onChange={(on) => void setSettings({ filesBack: on ? null : false })}
        />
      </Line>
      <div className="flex min-h-12 items-center gap-4 px-4 py-1.5">
        <p role="status" className="min-w-0 flex-1 text-small text-muted-foreground tabular-nums">
          {bytes === undefined ? null : bytes > 0 ? words.size(sizeText(bytes)) : words.nothing}
        </p>
        <Button disabled={!bytes} onClick={() => setAsked(true)}>
          {words.forget}
        </Button>
      </div>
      <Confirm
        open={isAsked}
        onClose={() => setAsked(false)}
        title={words.forgetTitle}
        text={words.forgetText}
        action={words.forget}
        onConfirm={erase}
      />
    </Card>
  );
}
