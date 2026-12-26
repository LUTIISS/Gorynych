import { useRef, useState } from "react";
import { returnFiles } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat } from "@/api/types";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { newKey } from "@/lib/key";
import { useSlow } from "@/lib/use-slow";
import { useWay } from "@/messages/looking";
import { atWork, stopAll } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { PeopleOfChat, usePeople } from "@/thread/people";
import { text } from "@/text";
import { ALL, type Choice, nothingLeft } from "./before";
import { FilesList } from "./files-list";
import { tellReturned } from "./undo";
import { type FilesOfPlace, useFilesBefore } from "./use-files-before";

interface FilesBackDialogProps {
  open: boolean;
  chatId?: string;
  /** The message before which the files were so. */
  seq: number;
  onClose(): void;
}

/** Files alone go back, and the conversation stays. */
export function FilesBackDialog({ open, chatId, seq, onClose }: FilesBackDialogProps) {
  const chat = useData((data) => data.chats.find(({ id }) => id === chatId));
  // Anew each time: what was read and ticked before may be long ago. It stays while the dialog fades away.
  const [turn, setTurn] = useState({ open, count: 0 });
  if (turn.open !== open) setTurn({ open, count: open ? turn.count + 1 : turn.count });
  if (!chat) return null;
  return (
    <PeopleOfChat chat={chat}>
      <Question key={turn.count} open={open} chat={chat} seq={seq} onClose={onClose} />
    </PeopleOfChat>
  );
}

function Question({ open, chat, seq, onClose }: { open: boolean; chat: Chat; seq: number; onClose(): void }) {
  const way = useWay(chat.id);
  // Whoever comes here wants them back, and sees which before the press.
  const [choice, choose] = useState<Choice>(ALL);
  const back = useFilesBefore(chat.id, { seq, way }, choice, choose, open);
  const [problem, setProblem] = useState<string>();
  const [isBusy, setBusy] = useState(false);
  /** The same for every try, so that a lost answer costs nothing. */
  const key = useRef(newKey());
  const { wish } = back;

  const takeBack = async () => {
    if (!wish) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const done = await returnFiles(chat.id, { key: key.current, seq, way, ...wish });
      onClose();
      tellReturned(chat.id, done);
    } catch (error) {
      setProblem(problemText(error));
      back.again();
    }
    setBusy(false);
  };

  const words = text.before;
  const has = back.list && !back.list.no && back.list.files.length > 0;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={words.title}
      description={has ? words.lead : undefined}
      footer={
        has ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {problem ? (
              <p role="alert" className="min-w-0 flex-1 basis-lane text-small text-danger">
                {problem}
              </p>
            ) : null}
            <Presses chat={chat} many={wish?.files.length ?? 0} isBusy={isBusy} onClose={onClose} onPress={() => void takeBack()} />
          </div>
        ) : undefined
      }
      roomy
    >
      <Content back={back} />
    </Dialog>
  );
}

function Content({ back: { list, problem, again, choice, choose } }: { back: FilesOfPlace }) {
  const words = text.before;
  const isSlow = useSlow(list === undefined && problem === undefined);
  if (problem !== undefined) return <Failure title={text.common.failed} problem={problem} onRetry={again} />;
  if (!list) return <div className="min-h-32">{isSlow ? <SkeletonRows count={3} className="h-9" /> : null}</div>;
  if (list.no) return <p className="text-soft-foreground">{words.no[list.no]}</p>;
  if (list.files.length > 0) return <FilesList list={list} choice={choice} onChoose={choose} className="-mx-2" />;
  return <p className="text-soft-foreground">{nothingLeft(list)}</p>;
}

interface PressesProps {
  chat: Chat;
  many: number;
  isBusy: boolean;
  onClose(): void;
  onPress(): void;
}

/** Whoever is at work would only change them again, so that one is stopped first. */
function Presses({ chat, many, isBusy, onClose, onPress }: PressesProps) {
  const { name } = usePeople();
  const busy = atWork(chat);
  const words = text.before;
  if (busy.length > 0) {
    return (
      <>
        <p role="status" className="min-w-0 flex-1 basis-lane text-small text-soft-foreground">
          {words.stopFirst(busy.map(({ id }) => name(id)))}
        </p>
        <Button onClick={() => stopAll(chat)}>{words.stop}</Button>
      </>
    );
  }
  return (
    <>
      <Button onClick={onClose}>{text.common.cancel}</Button>
      <Button variant="primary" disabled={many === 0 || isBusy} onClick={onPress} className="tabular-nums">
        {many > 0 ? words.back(many) : words.act}
      </Button>
    </>
  );
}
