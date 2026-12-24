import { Link } from "wouter";
import type { Project, Session } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { shownOf } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { useOverlay } from "@/lib/overlay";
import { shortAgo } from "@/lib/time";
import { sessionsAddress } from "@/lib/windows";
import { TerminalSign } from "@/sessions/terminal-sign";
import { keyOf, whereOf } from "@/sessions/sessions";
import { chatRow, useKeptFocus } from "@/shell/chat-row";
import { providerNames, text } from "@/text";

interface LiveRowsProps {
  sessions: Session[];
  now: number;
  /** For the sidebar, where a line is all there is. */
  dense?: boolean;
  /** The project they stand under. Without one each says where it is. */
  project?: Project;
  /** Nothing is left out. */
  all?: boolean;
}

/** Conversations that are open in a terminal, among the chats of their project. A press asks whether one goes on here. */
export function LiveRows({ sessions, now, dense, project, all }: LiveRowsProps) {
  const shown = all ? sessions : shownOf(sessions);
  const left = sessions.length - shown.length;
  const Row = dense ? DenseRow : WideRow;
  return (
    <>
      {shown.map((session) => (
        <li key={keyOf(session)}>
          <Row session={session} now={now} place={project ? undefined : whereOf(session)} />
        </li>
      ))}
      {left > 0 ? (
        <li>
          <Link
            href={sessionsAddress({ projectId: project?.id })}
            aria-label={project ? text.sessions.moreOf(left, project.name) : undefined}
            className={cn(
              "flex items-center rounded-lg ps-7.5 pe-2 text-small text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground",
              dense ? "min-h-row" : "min-h-control",
            )}
          >
            {text.sessions.more(left)}
          </Link>
        </li>
      ) : null}
    </>
  );
}

interface RowProps {
  session: Session;
  now: number;
  /** The folder, when nothing above says it. */
  place?: string;
}

const stateOf = ({ live = "idle" }: Session) => text.sessions.inTerminal(text.sessions.live[live]);

function DenseRow({ session, now, place }: RowProps) {
  const overlay = useOverlay();
  const kept = useKeptFocus(keyOf(session), "data-session");
  const { title, at } = session;
  return (
    <div {...kept} className={chatRow}>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => overlay.open("session", keyOf(session))}
        className={cn(
          "flex min-w-0 flex-1 gap-2 rounded-lg px-2 text-start text-small",
          place ? "items-start py-1.5" : "min-h-row items-center",
        )}
      >
        <TerminalSign of={session} className={cn(place && "mt-0.5")} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span title={`${title}\n${stateOf(session)}`} className="truncate text-soft-foreground">
            {title}
          </span>
          {place ? <span className="truncate text-muted-foreground">{place}</span> : null}
          <span className="sr-only">{stateOf(session)}</span>
        </span>
        <time dateTime={at} className="shrink-0 text-label text-muted-foreground tabular-nums">
          {shortAgo(at, now)}
        </time>
      </button>
    </div>
  );
}

function WideRow({ session, now, place }: RowProps) {
  const overlay = useOverlay();
  const kept = useKeptFocus(keyOf(session), "data-session");
  const { title, at, provider } = session;
  return (
    <div {...kept} className={chatRow}>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => overlay.open("session", keyOf(session))}
        // Its time stands under those of the chats, which have a menu at the end.
        className="flex min-w-0 flex-1 gap-2.5 rounded-lg py-2 ps-2 pe-control text-start"
      >
        <TerminalSign of={session} className="mt-1.25" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{title}</span>
          <span className="flex min-w-0 gap-2 text-small text-muted-foreground">
            <span className="truncate">{stateOf(session)}</span>
            {place ? <span className="max-w-2/3 shrink-0 truncate">{place}</span> : null}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1.5">
          <time dateTime={at} className="text-small text-muted-foreground tabular-nums">
            {shortAgo(at, now)}
          </time>
          <ProviderMark provider={provider} className="size-3.5" />
          <span className="sr-only">{providerNames[provider]}</span>
        </span>
      </button>
    </div>
  );
}
