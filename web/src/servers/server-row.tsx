import { Copy, Eraser, Play, RotateCw, ScrollText, Server as ServerIcon, Square } from "lucide-react";
import { type ReactNode, useState } from "react";
import { endServer, forgetServer, readServerLog, restartServer, startServer } from "@/api/calls";
import type { Project, Resting, Server } from "@/api/types";
import { ChatLink } from "@/components/chat-link";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { type MenuGroups, MoreButton } from "@/components/ui/menu";
import { Ringed } from "@/components/ui/ringed";
import { Tip } from "@/components/ui/tooltip";
import { copyWithWord } from "@/lib/copy";
import { useNow } from "@/lib/hooks";
import { pathWithin, shortPath } from "@/lib/path";
import { ago, span } from "@/lib/time";
import { useChatHere } from "@/papers/here";
import { titleOf } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { text } from "@/text";
import { Facts, Line, Processor } from "./line";
import { Log } from "./log";
import { Part } from "./part";
import { Place } from "./place";
import { useDeed } from "./use-deed";

interface ListProps {
  project: Project;
  /** Something has changed, and the list is asked for once more. */
  onDone(): Promise<void>;
}

export function Runs({ project, runs, onDone }: ListProps & { runs: Server[] }) {
  const { isBusy, problem, run } = useDeed(onDone);
  const words = text.servers;
  // One after the other: a server often waits for another one to be gone.
  const stopAll = async () => {
    for (const { id } of runs) await endServer(project.id, id);
  };
  return (
    <Part
      title={words.runs}
      problem={problem}
      side={
        runs.length > 1 ? (
          <Button variant="ghost" size="compact" disabled={isBusy} onClick={() => void run(stopAll)}>
            {words.stopAll}
          </Button>
        ) : null
      }
    >
      <Questions>
        {(ask) => (
          <ul>
            {runs.map((server) => (
              <Running key={server.id} project={project} server={server} onDone={onDone} onAsk={ask} />
            ))}
          </ul>
        )}
      </Questions>
    </Part>
  );
}

export function Rests({ project, rests, onDone }: ListProps & { rests: Resting[] }) {
  return (
    <Part title={text.servers.rests}>
      <Questions>
        {(ask) => (
          <ul>
            {rests.map((server) => (
              <AtRest key={server.kept} project={project} server={server} onDone={onDone} onAsk={ask} />
            ))}
          </ul>
        )}
      </Questions>
    </Part>
  );
}

/** What is asked before a command runs from here for the first time. */
interface Question {
  name: string;
  command: string;
  folder: string;
  isAgain: boolean;
  run(): Promise<unknown>;
}

/** The question stands beside the rows and not within one: that row may be gone by the time of the answer. */
function Questions({ children }: { children(ask: (question: Question) => void): ReactNode }) {
  const [question, setQuestion] = useState<Question>();
  const [isOpen, setOpen] = useState(false);
  const words = text.servers.ask;
  const ask = (next: Question) => {
    setQuestion(next);
    setOpen(true);
  };
  return (
    <>
      {children(ask)}
      {question ? (
        <Confirm
          open={isOpen}
          onClose={() => setOpen(false)}
          title={words.title(question.name)}
          text={words.text}
          action={question.isAgain ? text.servers.again : text.servers.start}
          isMild
          onConfirm={question.run}
        >
          <pre className="scroller mt-3 max-h-40 rounded-lg bg-sunken p-3 font-mono text-small whitespace-pre-wrap wrap-anywhere">{question.command}</pre>
          <p className="mt-2 text-small text-muted-foreground wrap-anywhere">{words.folder(shortPath(question.folder))}</p>
        </Confirm>
      ) : null}
    </>
  );
}

interface RowProps<T> extends ListProps {
  server: T;
  onAsk(question: Question): void;
}

function Running({ project, server, onDone, onAsk }: RowProps<Server>) {
  const { id, name, command, folder, ports = [], since, memory, processor, chatId, kept, isKnown, hasLog } = server;
  const now = useNow();
  const { isBusy, problem, run } = useDeed(onDone);
  const [showsLog, setShowsLog] = useState(false);
  const words = text.servers;
  const again = () => {
    const restart = (agreed: boolean) => restartServer(project.id, id, agreed);
    if (isKnown) void run(() => restart(false));
    else onAsk({ name, command, folder, isAgain: true, run: () => restart(true).then(onDone) });
  };
  const actions: MenuGroups = [
    [
      ...(kept ? [{ label: words.again, icon: RotateCw, run: again }] : []),
      ...(hasLog ? [{ label: words.log, icon: ScrollText, run: () => setShowsLog(true) }] : []),
      { label: words.copyCommand, icon: Copy, run: () => void copyWithWord(command) },
    ],
  ];
  return (
    <>
      <Line
        icon={ServerIcon}
        look="runs"
        isBusy={isBusy}
        name={name}
        about={command}
        memory={memory}
        problem={problem}
        buttons={
          <>
            <Tip label={words.stop}>
              <Ringed label={words.stopOf(name)} icon={Square} disabled={isBusy} onClick={() => void run(() => endServer(project.id, id))} />
            </Tip>
            <MoreButton label={words.more(name)} groups={actions} />
          </>
        }
      >
        <Facts>
          {ports.map((port) => (
            <Place key={port} port={port} projectId={project.id} />
          ))}
          <span>{span(now - Date.parse(since))}</span>
          <Processor share={processor} />
        </Facts>
        <Whose chatId={chatId} folder={pathWithin(folder, project.path)} />
      </Line>
      {kept ? <Log open={showsLog} onClose={() => setShowsLog(false)} name={name} read={() => readServerLog(project.id, kept)} /> : null}
    </>
  );
}

function AtRest({ project, server: { kept, name, command, folder, chatId, at, isKnown, hasLog }, onDone, onAsk }: RowProps<Resting>) {
  const now = useNow();
  const { isBusy, problem, run } = useDeed(onDone);
  const [showsLog, setShowsLog] = useState(false);
  const words = text.servers;
  const start = () => {
    if (isKnown) void run(() => startServer(project.id, kept, false));
    else onAsk({ name, command, folder, isAgain: false, run: () => startServer(project.id, kept, true).then(onDone) });
  };
  const actions: MenuGroups = [
    [
      ...(hasLog ? [{ label: words.log, icon: ScrollText, run: () => setShowsLog(true) }] : []),
      { label: words.copyCommand, icon: Copy, run: () => void copyWithWord(command) },
    ],
    [{ label: words.forget, icon: Eraser, run: () => void run(() => forgetServer(project.id, kept)) }],
  ];
  return (
    <>
      <Line
        icon={ServerIcon}
        look="rests"
        isBusy={isBusy}
        name={name}
        about={command}
        problem={problem}
        buttons={
          <>
            <Tip label={words.start}>
              <Ringed label={words.startOf(name)} icon={Play} disabled={isBusy} onClick={start} />
            </Tip>
            <MoreButton label={words.more(name)} groups={actions} />
          </>
        }
      >
        <Facts>
          <span>{words.at(ago(at, now))}</span>
        </Facts>
        <Whose chatId={chatId} folder={pathWithin(folder, project.path)} />
      </Line>
      <Log open={showsLog} onClose={() => setShowsLog(false)} name={name} read={() => readServerLog(project.id, kept)} />
    </>
  );
}

/** Out of which chat it is, and in which folder of the project. Without a chat the person has started it in a terminal. */
function Whose({ chatId, folder }: { chatId: string | undefined; folder: string | undefined }) {
  const chat = useData((data) => data.chats.find(({ id }) => id === chatId));
  const isHere = useChatHere() === chatId;
  const words = text.servers;
  return (
    <p className="mt-0.5 flex min-w-0 gap-x-2 text-muted-foreground">
      {chat && !isHere ? (
        <ChatLink
          chatId={chat.id}
          // A finger finds it below its words. Above them are the addresses.
          className="min-w-0 truncate rounded-sm text-soft-foreground hover:underline pointer-coarse:-mb-6.5 pointer-coarse:pb-6.5"
        >
          {titleOf(chat)}
        </ChatLink>
      ) : (
        <span className="shrink-0">{chatId === undefined ? words.terminal : isHere ? words.here : words.chatIsGone}</span>
      )}
      {folder ? <span className="min-w-0 truncate">{words.inside(folder)}</span> : null}
    </p>
  );
}
