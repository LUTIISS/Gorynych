import { useTrouble } from "@/health/known";
import { onThisMac } from "@/lib/link";
import { accountName } from "@/lib/names";
import { inApp } from "@/lib/windows";
import { lastSent, useNewsHere } from "@/news/here";
import { isTaken } from "@/news/sent";
import { useOutside } from "@/outside/use-outside";
import { useApp } from "@/settings/app-settings";
import { type SettingsSection, settingsAddress } from "@/settings/map";
import { readNotices } from "@/settings/notices";
import { useData } from "@/state/data";
import { useSetting } from "@/state/settings";
import { useStore } from "@/state/store";
import { text } from "@/text";

export interface Need {
  section: SettingsSection;
  words: string;
  to: string;
}

/** What does not work until the person does something about it. It stands over all sections, and most of the time there is nothing. */
export function useNeeds(): Need[] {
  const accounts = useData((data) => data.accounts);
  const update = useData((data) => data.update);
  const way = useOutside();
  const kind = useSetting("notices", readNotices);
  const isHere = useNewsHere();
  const last = useStore(lastSent, (sent) => sent);
  const shown = useApp().facts?.window?.notices;
  const trouble = useTrouble();
  const words = text.setup.needs;
  const need = (section: SettingsSection, words: string, line?: string): Need => ({ section, words, to: settingsAddress(section, line) });

  const isMute = onThisMac() ? shown === false : isHere === "denied";
  return [
    ...accounts.filter(({ status }) => status === "signed_out").map((account) => need("accounts", words.signedOut(accountName(account)))),
    ...(way?.step === "broken" ? [need("devices", words.outside)] : []),
    ...(isMute && kind !== "none" ? [need("notices", onThisMac() ? words.notices : words.noticesHere)] : []),
    // The switch is on, and all the same nothing comes.
    ...(isHere === "on" && last && !isTaken(last) ? [need("notices", words.noticesLost, "phone")] : []),
    ...(update && update.problem === undefined && inApp() ? [need("app", words.update(update.version), "update")] : []),
    ...(trouble ? [need("state", trouble.words)] : []),
  ];
}
