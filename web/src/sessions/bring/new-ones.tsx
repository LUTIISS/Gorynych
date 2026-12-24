import { Switch } from "@/components/ui/switch";
import { setSettings, useSetting, words } from "@/state/settings";
import { text } from "@/text";

/** As the core knows it (crates/core/src/bring.rs): the moment since when. */
const SETTING = "bringNew";

/** From now on new conversations of the terminal come by themselves. What was there before stays where it is. */
export function NewOnes() {
  const since = useSetting(SETTING, words());
  const { byThemselves, byThemselvesText } = text.bringing;
  return (
    <Switch
      label={byThemselves}
      hint={byThemselvesText}
      on={since !== ""}
      onChange={(on) => void setSettings({ [SETTING]: on ? new Date().toISOString() : null })}
    />
  );
}
