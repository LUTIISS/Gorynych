import { type FormEvent, useEffect, useState } from "react";
import { changeChat, removeProject } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat } from "@/api/types";
import { end } from "@/choosing/state";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { placeOf } from "@/lib/chats";
import { shortName } from "@/lib/names";
import { type Asked, asked, atWork, erase, eraseAll, eraseMany, removeManyNow, removeNow, stopAsking, titleOf } from "@/state/chat-actions";
import { dropProject, putChat, useData } from "@/state/data";
import { useStore } from "@/state/store";
import { text } from "@/text";
import { MoveChats, whereTo } from "@/sorting/move-chats";

/** Questions about chats and projects, wherever they were asked from: a row, a menu, a header. */
export function ChatQuestions() {
  const question = useStore(asked, (value) => value);
  const inTrash = useData((data) => data.chats.filter((chat) => placeOf(chat) === "trash").length);
  // The words stay while the dialog fades away.
  const [kept, setKept] = useState<Asked>();
  useEffect(() => {
    if (question) setKept(question);
  }, [question]);
  const shown = question ?? kept;
  const chat = shown && "chat" in shown ? shown.chat : undefined;
  const many = shown?.kind === "removeMany" || shown?.kind === "eraseMany" ? shown.chats : [];
  const project = shown?.kind === "project" ? shown.project : undefined;
  const words = text.actions;
  const isOpen = (kind: Asked["kind"]) => question?.kind === kind;

  return (
    <>
      <Dialog open={isOpen("rename")} onClose={stopAsking} title={words.renameTitle}>
        {chat ? <Rename chat={chat} /> : null}
      </Dialog>
      <Dialog open={isOpen("move")} onClose={stopAsking} title={shown?.kind === "move" ? whereTo(shown.chats) : ""}>
        {shown?.kind === "move" ? <MoveChats key={shown.chats.map(({ id }) => id).join()} chats={shown.chats} to={shown.to} /> : null}
      </Dialog>
      <Confirm
        open={isOpen("remove")}
        onClose={stopAsking}
        title={chat ? words.removeTitle(titleOf(chat)) : ""}
        text={chat ? words.removeText(atWork(chat).map((member) => shortName(member, chat.members))) : ""}
        action={words.removeAction}
        onConfirm={() => (chat ? removeNow(chat) : Promise.resolve())}
      />
      <Confirm
        open={isOpen("erase")}
        onClose={stopAsking}
        title={chat ? words.eraseTitle(titleOf(chat)) : ""}
        text={words.eraseText}
        action={words.erase}
        onConfirm={() => (chat ? erase(chat) : Promise.resolve())}
      />
      <Confirm
        open={isOpen("removeMany")}
        onClose={stopAsking}
        title={text.choosing.removeTitle(many.length)}
        text={text.choosing.removeText(many.filter((one) => atWork(one).length > 0).length)}
        action={words.removeAction}
        onConfirm={() => {
          end();
          return removeManyNow(many);
        }}
      />
      <Confirm
        open={isOpen("eraseMany")}
        onClose={stopAsking}
        title={text.choosing.eraseTitle(many.length)}
        text={text.choosing.eraseText}
        action={words.erase}
        onConfirm={() => {
          end();
          return eraseMany(many);
        }}
      />
      <Confirm
        open={isOpen("empty")}
        onClose={stopAsking}
        title={words.emptyTitle}
        text={words.emptyText(inTrash)}
        action={words.emptyAction}
        onConfirm={eraseAll}
      />
      <Confirm
        open={isOpen("project")}
        onClose={stopAsking}
        title={project ? text.projects.removeTitle(project.name) : ""}
        text={text.projects.removeText}
        action={text.projects.remove}
        onConfirm={async () => {
          if (!project) return;
          await removeProject(project.id);
          dropProject(project.id);
        }}
      />
    </>
  );
}

function Rename({ chat }: { chat: Chat }) {
  const [title, setTitle] = useState(chat.title);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const wanted = title.trim();
    if (!wanted || busy) return;
    if (wanted === chat.title) return stopAsking();
    setBusy(true);
    setProblem(undefined);
    try {
      putChat(await changeChat(chat.id, { title: wanted }));
      stopAsking();
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field
        label={text.settings.name}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onFocus={(event) => event.target.select()}
        problem={problem}
        autoComplete="off"
        enterKeyHint="done"
        autoFocus
      />
      <Button type="submit" variant="primary" className="self-start" disabled={busy || !title.trim()}>
        {text.common.save}
      </Button>
    </form>
  );
}
