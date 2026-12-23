import { type FormEvent, useEffect, useState } from "react";
import { changeChat } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { placeOf } from "@/lib/chats";
import { shortName } from "@/lib/names";
import { type Asked, asked, atWork, erase, eraseAll, removeNow, stopAsking, titleOf } from "@/state/chat-actions";
import { putChat, useData } from "@/state/data";
import { useStore } from "@/state/store";
import { text } from "@/text";

/** Questions about chats, wherever they were asked from: a row, a menu, a header. */
export function ChatQuestions() {
  const question = useStore(asked, (value) => value);
  const inTrash = useData((data) => data.chats.filter((chat) => placeOf(chat) === "trash").length);
  // The words stay while the dialog fades away.
  const [kept, setKept] = useState<Asked>();
  useEffect(() => {
    if (question) setKept(question);
  }, [question]);
  const shown = question ?? kept;
  const chat = shown && shown.kind !== "empty" ? shown.chat : undefined;
  const words = text.actions;
  const isOpen = (kind: Asked["kind"]) => question?.kind === kind;

  return (
    <>
      <Dialog open={isOpen("rename")} onClose={stopAsking} title={words.renameTitle}>
        {chat ? <Rename chat={chat} /> : null}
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
        open={isOpen("empty")}
        onClose={stopAsking}
        title={words.emptyTitle}
        text={words.emptyText(inTrash)}
        action={words.emptyAction}
        onConfirm={eraseAll}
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
