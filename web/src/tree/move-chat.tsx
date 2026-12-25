import { type FormEvent, useMemo, useState } from "react";
import { moveChat } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat } from "@/api/types";
import { ProjectPicker } from "@/components/project-picker";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { newestFirst } from "@/lib/chats";
import { shortName } from "@/lib/names";
import { useOverlay } from "@/lib/overlay";
import { CopyChoice, useCopies } from "@/project/copy-choice";
import { stopAsking, titleOf } from "@/state/chat-actions";
import { putChat, useData } from "@/state/data";
import { hideNotice, showNotice } from "@/state/notice";
import { text } from "@/text";
import type { TreePlace } from "./state";

/** Where the chat works at this moment. */
const placeOf = ({ projectId, folder }: Chat): TreePlace => ({ projectId, at: folder });

/** Tells it, and leaves the way back open for a while. */
async function move(chat: Chat, to: TreePlace, name: string) {
  const moved = await moveChat(chat.id, to.projectId, to.at);
  putChat(moved);
  const back = () => {
    hideNotice();
    const before = placeOf(chat);
    moveChat(chat.id, before.projectId, before.at).then(putChat, (error: unknown) => showNotice(text.actions.failed(problemText(error))));
  };
  showNotice(text.move.done(titleOf(chat), name), { label: text.actions.undo, run: back });
}

/** To which project, and what it means for everybody in the chat. */
export function MoveChat({ chat, to }: { chat: Chat; to?: TreePlace }) {
  const projects = useData((data) => data.projects);
  const chats = useData((data) => data.chats);
  const { open } = useOverlay();
  const [chosen, setChosen] = useState<TreePlace | undefined>(to);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const copies = useCopies(chosen?.projectId);
  const canStay = useCopies(chat.projectId).length > 1;
  // Where somebody was last is where a chat has most likely belonged from the beginning.
  const ordered = useMemo(() => {
    const fresh = [...new Set(chats.toSorted(newestFirst).map(({ projectId }) => projectId))];
    const place = (id: string) => (fresh.includes(id) ? fresh.indexOf(id) : fresh.length);
    // Its own project is worth a choice when it lies in several folders.
    return projects.filter(({ id }) => id !== chat.projectId || canStay).toSorted((a, b) => place(a.id) - place(b.id));
  }, [projects, chats, chat.projectId, canStay]);
  const project = projects.find(({ id }) => id === chosen?.projectId);
  const words = text.move;
  const isThere = chosen?.projectId === chat.projectId && chosen.at === chat.folder;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!chosen || !project || busy || isThere) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await move(chat, chosen, project.name);
      stopAsking();
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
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
      <p className="text-small text-soft-foreground">{words.about}</p>
      {chat.members.length > 0 ? (
        <ul className="flex flex-col gap-1.5 text-small">
          {chat.members.map((member) => (
            <li key={member.id} className="flex items-baseline gap-2">
              <ProviderMark provider={member.provider} className="translate-y-0.5" />
              <span className="min-w-0">
                <span className="font-medium">{shortName(member, chat.members)}</span>{" "}
                <span className="text-soft-foreground">{words.remembers[member.provider]}</span>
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
