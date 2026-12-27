import type { Provider } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { Card, Line } from "@/settings/parts";
import { useData } from "@/state/data";
import { setUsualMinds, takeUsualEverywhere, useOthers } from "@/state/minds";
import { programNames, providerNames, text } from "@/text";
import { chatsOf, hasOwn, NOTHING } from "./mind";
import { MindSelect } from "./mind-button";
import { subjectOf, useMinds } from "./subject";

const all = Object.keys(providerNames) as Provider[];

/** Which model works and how hard it thinks when nothing else was chosen in a chat: one line for each program that is on the Mac. */
export function MindsSettings() {
  const accounts = useData((data) => data.accounts);
  const there = all.filter((provider) => accounts.some((account) => account.provider === provider && account.status !== "not_installed"));
  if (there.length === 0) return null;
  return (
    <Line id="mind">
      <Card title={text.mind.title} below={text.mind.usually}>
        {there.map((provider) => (
          <UsualMind key={provider} provider={provider} />
        ))}
      </Card>
    </Line>
  );
}

function UsualMind({ provider }: { provider: Provider }) {
  const accounts = useData((data) => data.accounts);
  const chats = useData((data) => data.chats);
  const minds = useMinds();
  const own = minds[provider] ?? NOTHING;
  const name = providerNames[provider];
  // The main one, as it is set up on this Mac. The others go by the same settings.
  const theirs = accounts.filter((account) => account.provider === provider);
  const account = theirs.find((one) => one.own && one.models.length > 0) ?? theirs.find(({ models }) => models.length > 0) ?? theirs[0];
  const subject = subjectOf({ id: provider, name, provider, account, own }, {});
  const { who, anew } = useOthers([provider]);
  const others = chatsOf(chats, who);
  const from = [
    hasOwn(own) ? undefined : text.mind.asProgram(programNames[provider]),
    others > 0 ? text.mind.own(others) : undefined,
    others > 0 && anew.length > 0 ? text.mind.anew(provider === "codex") : undefined,
  ];
  return (
    <div className="flex flex-col gap-2.5 px-4 py-3 md:flex-row md:items-center md:justify-between md:gap-6">
      <div className="flex min-w-0 items-start gap-2.5">
        <ProviderMark provider={provider} className="mt-1" />
        <div className="min-w-0">
          <p>{name}</p>
          <p className="mt-0.5 text-small text-pretty text-muted-foreground empty:hidden">{from.filter(Boolean).join(" ")}</p>
          {others > 0 ? (
            <Button
              variant="ghost"
              size="compact"
              className="-mx-3 -mb-1.5"
              aria-label={`${text.mind.takeAll}: ${name}`}
              onClick={() => void takeUsualEverywhere([provider])}
            >
              {text.mind.takeAll}
            </Button>
          ) : null}
        </div>
      </div>
      <div className="min-w-0 shrink-0 md:w-64">
        <MindSelect
          label={`${text.mind.title}: ${name}`}
          subjects={[subject]}
          onChoose={({ [provider]: mind }) => void setUsualMinds({ [provider]: mind ?? NOTHING })}
          isForAll
        />
      </div>
    </div>
  );
}
