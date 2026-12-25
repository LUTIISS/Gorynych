import { useMemo, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import { commonMode } from "@/lib/modes";
import { useData } from "@/state/data";
import { useModeOf } from "@/state/modes";
import { newChatDraft, readMode } from "@/state/new-chat";
import { useSetting } from "@/state/settings";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { type Chain, chainOf, idOf, type Place } from "./bounds";
import { BoundsEditor } from "./editor";

interface BoundsDialogProps {
  open: boolean;
  /** What it is about, see `subjectOf`. */
  subject: string | null;
  onClose(): void;
}

export function BoundsDialog({ open, subject, onClose }: BoundsDialogProps) {
  const chats = useData((data) => data.chats);
  const chain = useMemo(() => chainOf(subject, chats), [subject, chats]);
  return (
    <Dialog open={open && chain !== undefined} onClose={onClose} title={text.bounds.title} roomy>
      {chain ? <Places key={chain[0]} chain={chain} /> : null}
    </Dialog>
  );
}

/** Here, in the project, or everywhere. It begins with the nearest: what somebody changes in passing is meant for this chat. */
function Places({ chain }: { chain: Chain }) {
  const words = text.bounds;
  const [place, go] = useState<Place>(chain[0]);
  const at = Math.max(0, chain.indexOf(place));
  const [nearest] = chain;
  const isOfChat = nearest === "new" || nearest.startsWith("chats/");
  const projects = useData((data) => data.projects);
  const kind = (one: Place) => (one === "everywhere" ? "everywhere" : one.startsWith("projects/") ? "project" : "chat");
  const whom = (one: Place) =>
    kind(one) === "project" ? words.whom.project(projects.find(({ id }) => id === idOf(one))?.name ?? "") : words.whom[kind(one) as "chat" | "everywhere"];
  const { mode, providers } = usePeopleIn(nearest);
  return (
    <div className="flex flex-col gap-4">
      {chain.length > 1 ? (
        <Segmented<Place>
          label={words.where}
          value={place}
          options={chain.map((one) => ({ value: one, label: words.places[kind(one)] }))}
          onChange={go}
        />
      ) : null}
      <p className="text-small text-muted-foreground">{whom(place)}</p>
      <BoundsEditor
        chain={chain.slice(at) as unknown as Chain}
        mode={at === 0 && isOfChat ? mode : undefined}
        providers={at === 0 ? providers : undefined}
        onGo={go}
      />
    </div>
  );
}

/** The mode of all who are in a chat, or will be, and their programs, as far as they are known. */
function usePeopleIn(place: Place) {
  const chat = useData((data) => data.chats.find(({ id }) => id === idOf(place)));
  const modeOf = useModeOf();
  const chosen = useStore(newChatDraft, ({ members }) => members);
  const usual = useSetting("mode", readMode);
  const accounts = useData((data) => data.accounts);
  const members = Object.entries(chosen ?? {});
  const modes = place === "new" ? members.map(([, { mode }]) => mode) : (chat?.members.map(modeOf) ?? []);
  const inForm = members.flatMap(([id]) => accounts.find((account) => account.id === id)?.provider ?? []);
  const providers = place === "new" ? inForm : (chat?.members.map(({ provider }) => provider) ?? []);
  return {
    mode: modes.length > 0 ? (commonMode(modes) ?? ("each" as const)) : usual,
    providers: providers.length > 0 ? providers : undefined,
  };
}
