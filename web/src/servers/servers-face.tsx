import type { Chat, Project } from "@/api/types";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { memoryText } from "@/lib/size";
import { text } from "@/text";
import { ContainerGroups } from "./container-row";
import { holdsOf, type Piece } from "./holds";
import { Part } from "./part";
import { Rests, Runs } from "./server-row";
import { useContainers, useServers } from "./use-servers";

/**
 * What runs for this project, and how much of the Mac it takes: first the chat that is open, then every server with its buttons, those that have
 * run here before, and the containers.
 */
export function ServersFace({ project, chat }: { project: Project; chat: Chat }) {
  const { servers, problem, look } = useServers(project.id);
  const { containers, look: lookIntoDocker } = useContainers(project.id);
  const words = text.servers;
  if (!servers) {
    if (!problem) return <Coming />;
    return (
      <div className="p-4">
        <Message title={words.failed} action={<Button onClick={() => void look()}>{text.common.retry}</Button>}>
          {problem}
        </Message>
      </div>
    );
  }
  const { rests } = servers;
  const holds = holdsOf(servers, containers, chat);
  // What the open chat has started stands first.
  const runs = servers.runs.toSorted((a, b) => Number(b.chatId === chat.id) - Number(a.chatId === chat.id));
  const isEmpty = runs.length === 0 && rests.length === 0;
  return (
    <>
      <section aria-label={words.memory} className="px-4 pt-3.5 pb-3">
        <p className="flex items-baseline justify-between gap-3">
          <span className="text-small text-soft-foreground">{holds.ofChat > 0 ? words.holds : words.holdsNothing}</span>
          {holds.ofChat > 0 ? <span className="text-title font-semibold tabular-nums">{memoryText(holds.ofChat)}</span> : null}
        </p>
        {holds.chat.length > 0 ? <Picture pieces={holds.chat} all={holds.ofChat} /> : null}
        {holds.ofProject > holds.ofChat ? (
          <p className="mt-2 text-small text-muted-foreground tabular-nums">
            {words.ofProject(memoryText(holds.ofProject), holds.ofContainers > 0 ? memoryText(holds.ofContainers) : undefined)}
          </p>
        ) : null}
      </section>
      {isEmpty ? (
        <Part title={words.runs}>
          <p className="text-small text-muted-foreground">{words.none}</p>
        </Part>
      ) : null}
      {runs.length > 0 ? <Runs project={project} runs={runs} onDone={look} /> : null}
      {rests.length > 0 ? <Rests project={project} rests={rests} onDone={look} /> : null}
      {containers ? <ContainerGroups project={project} containers={containers} onDone={lookIntoDocker} /> : null}
    </>
  );
}

const colours: Record<Piece["kind"], string> = {
  claude: "bg-claude",
  codex: "bg-codex",
  antigravity: "bg-antigravity",
  server: "bg-bar",
  containers: "bg-bar",
};

/** Who of the chat holds how much. The line shows it at a glance, and the words under it say it to everybody. */
function Picture({ pieces, all }: { pieces: Piece[]; all: number }) {
  return (
    <>
      <div aria-hidden="true" className="mt-2 flex h-1.5 gap-0.5 overflow-hidden rounded-full">
        {pieces.map(({ key, kind, size }) => (
          <span key={key} className={`min-w-1 rounded-full ${colours[kind]}`} style={{ flexGrow: size / all, flexBasis: 0 }} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3.5 gap-y-0.5 text-small text-soft-foreground tabular-nums">
        {pieces.map(({ key, name, kind, size }) => (
          <li key={key} className="flex min-w-0 max-w-full items-center gap-1.5">
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${colours[kind]}`} />
            <span className="min-w-0 truncate">{name}</span>
            <span className="shrink-0 text-muted-foreground">{memoryText(size)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

const Coming = () => (
  <div role="status" aria-label={text.servers.coming} className="flex flex-col gap-3 p-4">
    {["w-1/2", "w-full", "w-3/4"].map((width) => (
      <span key={width} className={`h-3.5 animate-breathe rounded-full bg-hover ${width}`} />
    ))}
  </div>
);
