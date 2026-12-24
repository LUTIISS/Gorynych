import { ArrowUp, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useId, useLayoutEffect, useMemo, useState } from "react";
import { useSearchParams } from "wouter";
import { say } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat } from "@/api/types";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { newKey } from "@/lib/key";
import { shortName } from "@/lib/names";
import { paperOf } from "@/lib/windows";
import { usePageTitle } from "@/shell/screen";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { MessageBox } from "@/thread/message-box";
import { text } from "@/text";
import { lay, useDesk } from "./desk";
import { PaperView } from "./paper-view";
import { Coming } from "./states";

interface Remark {
  words: string;
  /** The member who has made the file, if anybody knows. */
  to?: string;
}

/** A file in a window of its own, for another screen. What one has to say about it goes to its chat from here as well. */
export function PaperWindow({ chatId, file }: { chatId: string; file: string }) {
  const path = useMemo(() => paperOf(file), [file]);
  const page = Number(useSearchParams()[0].get("at")) || undefined;
  const chat = useData((data) => data.chats.find(({ id }) => id === chatId));
  const isReady = useData((data) => data.ready);
  const desk = useDesk(chatId);
  const [remark, setRemark] = useState<Remark>();
  const name = path?.split("/").at(-1);
  const seen = desk?.papers.find((paper) => paper.path === desk.active);
  usePageTitle(seen?.name ?? name);

  useEffect(() => {
    if (path && name) lay(chatId, { path, name, kind: "other", page });
  }, [chatId, path, name, page]);
  const onSay = useCallback((words: string, to?: string) => setRemark({ words, to }), []);

  if (isReady && !chat) {
    return (
      <div className="p-5 pt-10">
        <Message title={text.chat.missing}>{text.chat.missingText}</Message>
      </div>
    );
  }
  if (!desk) return <Coming />;
  const canSay = chat && !chat.deletedAt && chat.members.length > 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-sidebar">
      <PaperView
        chatId={chatId}
        desk={desk}
        title={(name) => <h1 className="text-title font-semibold">{name}</h1>}
        onSay={canSay ? onSay : undefined}
      />
      {canSay && remark ? <RemarkField key={remark.words} chat={chat} remark={remark} onDone={() => setRemark(undefined)} /> : null}
    </div>
  );
}

function RemarkField({ chat, remark, onDone }: { chat: Chat; remark: Remark; onDone(): void }) {
  const [words, setWords] = useState(remark.words);
  const field = useId();
  // One goes on behind what stands there already.
  useLayoutEffect(() => {
    const box = document.getElementById(field) as HTMLTextAreaElement;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }, [field]);
  const [isSending, setSending] = useState(false);
  const known = text.papers.remark;
  // The one who checks gets the word by itself.
  const usual = chat.members.filter(({ id }) => chat.members.length === 1 || id !== chat.check?.by);
  const maker = chat.members.filter(({ id }) => id === remark.to);
  const to = maker.length > 0 ? maker : usual;
  const names = to.map((member) => shortName(member, chat.members));
  const isEmpty = words.trim() === remark.words.trim() || words.trim() === "";

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (isEmpty || isSending) return;
    setSending(true);
    try {
      await say(chat.id, { key: newKey(), text: words.trim(), to: to.map(({ id }) => id) });
      showNotice(known.sent(names));
      onDone();
    } catch (error) {
      setSending(false);
      showNotice(text.papers.failed(problemText(error)));
    }
  };
  return (
    <form
      onSubmit={send}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onDone();
      }}
      className="flex shrink-0 items-end gap-1 border-t bg-card p-2"
    >
      <MessageBox
        id={field}
        aria-label={known.to(names)}
        placeholder={known.to(names)}
        value={words}
        onChange={setWords}
        onSubmit={() => void send()}
        enterKeyHint="send"
        autoComplete="off"
        className="px-2 py-2"
      />
      <Button variant="ghost" size="icon" aria-label={text.common.cancel} onClick={onDone} className="[&_svg]:size-4">
        <X />
      </Button>
      <Button type="submit" variant="primary" size="icon" className="rounded-full" disabled={isEmpty || isSending} aria-label={text.composer.send}>
        <ArrowUp />
      </Button>
    </form>
  );
}
