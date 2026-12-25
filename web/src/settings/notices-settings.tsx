import type { AppFacts } from "@/api/types";
import { onThisMac } from "@/lib/link";
import { inApp } from "@/lib/windows";
import { useNewsHere } from "@/news/here";
import { NewsHere } from "@/news/news-here";
import { NewsOfPhones } from "@/news/news-of-phones";
import { SoundSettings } from "@/news/sound-settings";
import { Choice } from "@/settings/choice";
import { Labelled, Line } from "@/settings/parts";
import { type NoticeKind, noticeKinds, readNotices } from "@/settings/notices";
import { setSettings, useSetting } from "@/state/settings";
import { text } from "@/text";

/** What is told, and where. */
export function NoticesSettings({ facts }: { facts: AppFacts | undefined }) {
  const kind = useSetting("notices", readNotices);
  const isHere = useNewsHere();
  const words = text.setup;
  const known = facts?.window !== undefined;
  const shown = facts?.window?.notices;
  const atHome = onThisMac();
  const where = !atHome ? text.news.everywhere : inApp() ? undefined : words.noticesOnMac;
  return (
    <>
      {/* The app on the Mac has notices of its own */}
      {atHome || isHere === "unknown" ? null : (
        <Line id="phone" className="rounded-xl border bg-card px-4 py-3">
          <NewsHere />
        </Line>
      )}
      {known && shown === false && kind !== "none" ? (
        <p className="rounded-lg bg-warning-tint px-3 py-2 text-small text-warning">{words.noticesOff}</p>
      ) : null}
      <Line id="kinds">
        <Choice<NoticeKind>
          label={words.noticesAbout}
          title={words.noticesAbout}
          hint={[known && shown === undefined ? words.noticesUnasked : where, words.noticesQuiet].filter(Boolean).join(" ")}
          value={kind}
          options={noticeKinds}
          nameOf={(one) => words.noticeKinds[one]}
          onChange={(one) => void setSettings({ notices: one === "all" ? null : one })}
        >
          {(one, hintId) => (
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{words.noticeKinds[one]}</span>
              <span id={hintId} className="mt-0.5 block text-muted-foreground">
                {words.noticeHints[one]}
              </span>
            </span>
          )}
        </Choice>
      </Line>
      <SoundSettings />
      {atHome ? (
        <Line id="phone">
          <Labelled label={words.lines.phoneNotices}>
            <NewsOfPhones />
          </Labelled>
        </Line>
      ) : null}
    </>
  );
}
