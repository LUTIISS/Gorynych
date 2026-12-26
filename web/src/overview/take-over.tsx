import { ExternalLink, MonitorSmartphone, X } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import type { Chat, Item } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { onThisMac } from "@/lib/link";
import { byKeyboard } from "@/lib/opener";
import { AnswerField } from "@/overview/answer-field";
import {
  type Answer,
  beginAnswer,
  collect,
  dropAnswer,
  leaveAnswer,
  sendAnswers,
  sendNow,
  useAnswers,
  useBegunAnswer,
  whomOf,
  withAnswered,
} from "@/overview/answers";
import { shownLine } from "@/overview/lines";
import { mayName, useNamed } from "@/papers/named";
import { PaperName } from "@/papers/paper-name";
import { isOnTheMac, openSite, showsSites, siteOf, useProjectHere } from "@/servers/site";
import { useData } from "@/state/data";
import { usePeople } from "@/thread/people";
import { text } from "@/text";

/** In a line of words, and as high as a finger. */
const small = "h-7 min-w-0 px-2 pointer-coarse:h-control [&_svg]:size-3.5";

const NONE: Item[] = [];

interface Answering {
  /** The lines, with those that were answered and are not in the overview any more. */
  items: Item[];
  /** Under the words of a line: what opens it, what can be said to it, and what was said. */
  foot(item: Item): ReactNode;
}

/** What the person has to say to the lines of one list: one field at a time, wherever it is opened. */
export function useAnswering(chat: Chat, list: Answer["list"], lines: Item[] = NONE): Answering {
  /** The line whose field was opened by a press, and not found open. */
  const [pressed, setPressed] = useState<string>();
  /** The hand on the keyboard goes on from what was just said. */
  const [fresh, setFresh] = useState<string>();
  const all = useAnswers(chat.id);
  const begun = useBegunAnswer(chat.id);
  const last = useData((data) => data.history[chat.id]?.events.findLast(({ body }) => body.kind === "answer")?.memberId);
  const words = text.overview.answers;

  const foot = (item: Item): ReactNode => {
    const about = shownLine(item.text);
    const answer = all.find(({ id }) => id === item.id);
    if (begun?.id === item.id) {
      const leave = (then?: (chatId: string, answer: Answer) => void) => {
        leaveAnswer(chat.id);
        then?.(chat.id, begun);
        setFresh(byKeyboard() ? item.id : undefined);
      };
      return (
        <AnswerField
          answer={begun}
          autoFocus={pressed === item.id}
          onWords={(words) => beginAnswer(chat.id, { ...begun, words })}
          onCollect={() => leave(collect)}
          onSend={() => leave(sendNow)}
          onClose={() => leave()}
        />
      );
    }
    const begin = (words: string) => {
      beginAnswer(chat.id, { id: item.id, list, about, words, to: whomOf(chat, item, last) });
      setPressed(item.id);
    };
    if (answer) {
      return (
        <Waiting
          answer={answer}
          autoFocus={fresh === item.id}
          onEdit={() => begin(answer.words)}
          onDrop={() => dropAnswer(chat.id, item.id)}
        />
      );
    }
    return (
      <div className="-ms-2 flex flex-wrap items-center gap-x-1">
        <Opens chatId={chat.id} item={item} />
        {item.done ? null : (
          <Button
            variant="ghost"
            size="compact"
            aria-label={`${words.begin[list]}: ${about}`}
            autoFocus={fresh === item.id}
            onClick={() => begin("")}
            className={small}
          >
            {words.begin[list]}
          </Button>
        )}
      </div>
    );
  };
  const items = useMemo(() => withAnswered(lines, list, begun ? [...all, begun] : all), [lines, list, all, begun]);
  return { items, foot };
}

interface WaitingProps {
  answer: Answer;
  autoFocus: boolean;
  onEdit(): void;
  onDrop(): void;
}

/** Said, and it goes with the others. */
function Waiting({ answer, autoFocus, onEdit, onDrop }: WaitingProps) {
  const words = text.overview.answers;
  return (
    <div className="relative my-1 rounded-lg border bg-background py-1.5 ps-3 pe-9 pointer-coarse:mt-3 pointer-coarse:pe-11">
      <button
        type="button"
        autoFocus={autoFocus}
        onClick={onEdit}
        title={text.overview.edit}
        className="block w-full cursor-text rounded-sm text-start whitespace-pre-wrap wrap-anywhere"
      >
        {answer.words.trim()}
      </button>
      <p className="text-muted-foreground">{words.waits}</p>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`${words.drop}: ${answer.about}`}
        title={words.drop}
        onClick={onDrop}
        className="absolute end-0 top-0 size-8 pointer-coarse:size-control [&_svg]:size-3.5"
      >
        <X />
      </Button>
    </div>
  );
}

const isPull = (address: string) => /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/.test(address);

/** A program with its words, and no path. */
const isCommand = (words: string) => /^[\w.-]+( |$)/.test(words) && !mayName(words.split(" ")[0]!);

/**
 * With what a line can be checked: the page, the file or the command that its message names. What an agent has written is a foreign
 * text: a command is only copied, and an address is seen before it is opened.
 */
function Opens({ chatId, item: { open = "", from } }: { chatId: string; item: Item }) {
  const words = text.overview.answers;
  const isPage = /^https?:\/\//i.test(open) && URL.canParse(open);
  const { place, papers } = useNamed(chatId, from ?? 0, isPage ? "" : open);
  const projectId = useProjectHere();
  if (open === "") return null;
  const site = isPage && showsSites() ? siteOf(open) : undefined;
  if (site && projectId) {
    return (
      <Button variant="ghost" size="compact" title={open} onClick={() => void openSite(projectId, site)} className={small}>
        <ExternalLink />
        {words.openPage}
      </Button>
    );
  }
  if (isPage && isOnTheMac(open) && !onThisMac()) {
    return (
      <span className="flex items-center gap-1.5 px-2 text-muted-foreground" title={open}>
        <MonitorSmartphone aria-hidden="true" className="size-3.5" />
        {words.onTheMac}
      </span>
    );
  }
  if (isPage) {
    return (
      <Button asChild variant="ghost" size="compact" className={small}>
        <a href={open} target="_blank" rel="noreferrer" title={open}>
          <ExternalLink />
          {isPull(open) ? words.openPull : words.openPage}
        </a>
      </Button>
    );
  }
  const end = `/${open.replace(/^\.\//, "")}`;
  // The Mac says whether there is such a file. Until then, and when there is none, nothing stands here.
  const paper = papers.find(({ said, path }) => said === open || path === open || path.endsWith(end));
  return (
    <div ref={place} className="flex min-w-0 items-center">
      {paper ? (
        <span className="min-w-0 truncate px-2 pointer-coarse:py-3.25 pointer-coarse:*:py-3.25">
          <PaperName chatId={chatId} paper={paper} />
        </span>
      ) : isCommand(open) ? (
        <CopyButton worded value={open} label={words.copyCommand} title={open} variant="ghost" size="compact" className={small} />
      ) : null}
    </div>
  );
}

/** At the edge of the overview, as long as something waits: one press sends all of it. */
export function AnswersFoot({ chat }: { chat: Chat }) {
  const { name, person } = usePeople();
  const all = useAnswers(chat.id);
  if (all.length === 0) return null;
  const words = text.overview.answers;
  const whom = [...new Set(all.flatMap(({ to }) => to))];
  const isOnlyRemarks = all.every(({ list }) => list === "check");
  return (
    <footer className="flex min-h-13 shrink-0 items-center gap-3 border-t bg-sidebar ps-4 pe-2 pb-safe-bottom text-small">
      <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
        {whom.map((id) => {
          const found = person(id);
          return found ? <ProviderMark key={id} provider={found.provider} className="size-3.5 shrink-0" /> : null;
        })}
        <span className="truncate">{text.common.names(whom.map(name))}</span>
      </span>
      <Button variant="primary" size="compact" className="ms-auto" onClick={() => sendAnswers(chat.id)}>
        {isOnlyRemarks ? words.sendRemarks(all.length) : words.sendAll(all.length)}
      </Button>
    </footer>
  );
}
