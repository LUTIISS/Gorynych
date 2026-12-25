import { EyeOff, Pencil, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { useLocation } from "wouter";
import type { Mirror as Seen, Mode } from "@/api/types";
import { countOf } from "@/bubbles/about";
import { never } from "@/bubbles/replies";
import { type MenuGroups, MoreButton } from "@/components/ui/menu";
import { ProviderMark } from "@/components/provider-mark";
import { skillAddress } from "@/library/where";
import { hasChanged } from "@/profile/profile";
import { settingsAddress } from "@/settings/map";
import { list, setSettings, setting } from "@/state/settings";
import { modeNames, providerNames, text } from "@/text";

const words = text.profile;

/** What the person does not want to see here any more. The Mac leaves it out then. */
const WITHOUT = "mirrorWithout";
async function leaveOut(what: string) {
  if (await setSettings({ [WITHOUT]: [...setting(WITHOUT, list), what] })) hasChanged();
}

/** A few lines in which one recognises oneself. Each leads to where it is set, and can be thrown out. */
export function Mirror({ mirror: { phrases, asks, skills }, mode }: { mirror: Seen; mode: Mode | undefined }) {
  const [, navigate] = useLocation();
  const [first, ...others] = phrases;
  if (!first && skills.length === 0) return <p className="rounded-xl border border-dashed px-4 py-4 text-soft-foreground">{words.nothing}</p>;
  const ofPhrase = (reply: Seen["phrases"][number]): MenuGroups => [
    [{ label: words.change, icon: Pencil, run: () => navigate(settingsAddress("replies")) }],
    [{ label: text.bubbles.never, icon: EyeOff, run: () => void never(reply, hasChanged) }],
  ];
  return (
    <dl className="overflow-clip rounded-xl border bg-card">
      {first ? (
        <Line term={words.says}>
          <div className="flex items-start gap-1">
            <p className="min-w-0 flex-1">
              <span className="text-title font-semibold wrap-anywhere">{words.quoted(first.words)}</span>
              <span className="mt-0.5 block text-small text-muted-foreground">{countOf(first)}</span>
            </p>
            <MoreButton label={words.about(first.words)} groups={ofPhrase(first)} className="-my-1.5 -me-2" />
          </div>
          {others.length > 0 ? (
            <ul className="mt-2.5 flex flex-wrap gap-1.5">
              {others.map((reply) => (
                <li key={reply.words} className="flex min-w-0 items-center rounded-full border ps-3 text-small">
                  <span className="min-w-0 truncate">{reply.words}</span>
                  <span className="ps-1.5 text-muted-foreground tabular-nums">{reply.times}</span>
                  <MoreButton label={words.about(reply.words)} groups={ofPhrase(reply)} />
                </li>
              ))}
            </ul>
          ) : null}
        </Line>
      ) : null}
      {asks.length > 0 ? (
        <Line term={words.asks}>
          <ul className="flex flex-col gap-1.5">
            {asks.map(({ words: said, provider, times, of }) => (
              <li key={said} className="flex items-center gap-2">
                <ProviderMark provider={provider} className="size-4 shrink-0" />
                <span className="min-w-0 flex-1">
                  {words.asksOne(said, providerNames[provider])} <span className="text-small text-muted-foreground">{words.timesOf(times, of)}</span>
                </span>
                <MoreButton
                  label={words.about(said)}
                  groups={[[{ label: words.leaveOut, icon: EyeOff, run: () => void leaveOut(`asks ${said}`) }]]}
                  className="-my-1.5 -me-2"
                />
              </li>
            ))}
          </ul>
        </Line>
      ) : null}
      {skills.length > 0 ? (
        <Line term={words.uses}>
          <ul className="flex flex-wrap gap-1.5">
            {skills.map(({ id, name, times }) => (
              <li key={name} className="flex min-w-0 items-center rounded-full border ps-3 text-small">
                <span className="min-w-0 truncate font-mono text-code">/{name}</span>
                <span className="ps-1.5 text-muted-foreground tabular-nums">{times}</span>
                <MoreButton
                  label={words.about(name)}
                  groups={[
                    id ? [{ label: words.openSkill, icon: Sparkles, run: () => navigate(skillAddress(id)) }] : [],
                    [{ label: words.leaveOut, icon: EyeOff, run: () => void leaveOut(`skill ${name}`) }],
                  ]}
                />
              </li>
            ))}
          </ul>
        </Line>
      ) : null}
      {mode ? (
        <Line term={words.begins}>
          <div className="flex items-center gap-1">
            <p className="min-w-0 flex-1">{words.beginsWith(modeNames[mode])}</p>
            <MoreButton
              label={words.about(words.begins)}
              groups={[[{ label: words.change, icon: Pencil, run: () => navigate(settingsAddress("chats", "mode")) }]]}
              className="-my-1.5 -me-2"
            />
          </div>
        </Line>
      ) : null}
    </dl>
  );
}

function Line({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-1.5 px-4 py-3.5 not-first:border-t sm:grid-cols-[9.5rem_minmax(0,1fr)]">
      <dt className="text-small text-muted-foreground sm:pt-0.5">{term}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}
