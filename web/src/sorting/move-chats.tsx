import { type FormEvent, useMemo, useState } from "react";
import type { Chat, Member } from "@/api/types";
import { end } from "@/choosing/state";
import { ProjectPicker } from "@/components/project-picker";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { newestFirst } from "@/lib/chats";
import { shortName } from "@/lib/names";
import { useOverlay } from "@/lib/overlay";
import { CopyChoice, useCopies } from "@/project/copy-choice";
import { stopAsking, titleOf } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { providerNames, text } from "@/text";
import type { TreePlace } from "@/tree/state";
import { moveThem } from "./moving";

export const whereTo = (chats: readonly Chat[]) => (chats.length === 1 ? text.move.title(titleOf(chats[0]!)) : text.move.titleMany(chats.length));

/** Whose memory it is about. In many chats at once a program is named and not every member. */
function programsOf(chats: readonly Chat[]): { key: string; provider: Member["provider"]; name: string }[] {
  const [only, ...others] = chats;
  if (only && others.length === 0) {
    return only.members.map((member) => ({ key: member.id, provider: member.provider, name: shortName(member, only.members) }));
  }
  const all = new Set(chats.flatMap(({ members }) => members.map(({ provider }) => provider)));
  return [...all].map((provider) => ({ key: provider, provider, name: providerNames[provider] }));
}

/** To which project, and what it means for everybody in them. */
export function MoveChats({ chats: moving, to }: { chats: Chat[]; to?: TreePlace }) {
  const projects = useData((data) => data.projects);
  const chats = useData((data) => data.chats);
  const { open } = useOverlay();
  const [chosen, setChosen] = useState<TreePlace | undefined>(to);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  /** The project they are all in, if there is one. */
  const from = moving.every(({ projectId }) => projectId === moving[0]?.projectId) ? moving[0]?.projectId : undefined;
  const { copies } = useCopies(chosen?.projectId);
  const canStay = useCopies(from).copies.length > 1;
  // Where somebody was last is where a chat has most likely belonged from the beginning.
  const ordered = useMemo(() => {
    const fresh = [...new Set(chats.toSorted(newestFirst).map(({ projectId }) => projectId))];
    const place = (id: string) => (fresh.includes(id) ? fresh.indexOf(id) : fresh.length);
    // Their own project is worth a choice when it lies in several folders.
    return projects.filter(({ id }) => id !== from || canStay).toSorted((a, b) => place(a.id) - place(b.id));
  }, [projects, chats, from, canStay]);
  const project = projects.find(({ id }) => id === chosen?.projectId);
  const words = text.move;
  const programs = programsOf(moving);
  const isThere = moving.every(({ projectId, folder }) => chosen?.projectId === projectId && chosen.at === folder);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!chosen || !project || busy || isThere) return;
    setBusy(true);
    setProblem(undefined);
    const moves = moving.map(({ id }) => ({ chatId: id, projectId: chosen.projectId, folder: chosen.at }));
    const refused = await moveThem(moving, moves, project.name);
    if (refused === undefined) {
      end();
      return stopAsking();
    }
    setProblem(refused);
    setBusy(false);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <ProjectPicker
          projects={ordered}
          chosen={project}
          onChoose={(projectId) => setChosen({ projectId })}
          onAdd={() => {
            stopAsking();
            open("folders");
          }}
        />
        {chosen && copies.length > 1 ? <CopyChoice copies={copies} chosen={chosen.at} onChoose={(at) => setChosen({ ...chosen, at })} /> : null}
      </div>
      <p className="text-small text-soft-foreground">{moving.length === 1 ? words.about : words.aboutMany}</p>
      {programs.length > 0 ? (
        <ul className="flex flex-col gap-1.5 text-small">
          {programs.map(({ key, provider, name }) => (
            <li key={key} className="flex items-baseline gap-2">
              <ProviderMark provider={provider} className="translate-y-0.5" />
              <span className="min-w-0">
                <span className="font-medium">{name}</span> <span className="text-soft-foreground">{words.remembers[provider]}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {problem ? (
        <p role="alert" className="text-small text-danger">
          {problem}
        </p>
      ) : null}
      <Button type="submit" variant="primary" className="self-start" disabled={!project || busy || isThere}>
        {words.action}
      </Button>
    </form>
  );
}
