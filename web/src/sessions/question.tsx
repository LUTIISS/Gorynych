import { useEffect, useMemo, useState } from "react";
import type { Account, Session } from "@/api/types";
import { Failure, Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { byRoom } from "@/lib/accounts";
import { useNow } from "@/lib/hooks";
import { shortName } from "@/lib/names";
import { byKeyboard } from "@/lib/opener";
import { ago } from "@/lib/time";
import { keyOf, remembers, whereOf } from "@/sessions/sessions";
import { chatOf, opener, useSession } from "@/sessions/shelf";
import { TerminalSign } from "@/sessions/terminal-sign";
import { useOpenSession } from "@/sessions/use-open";
import { canGoOn, Who } from "@/sessions/who";
import { useData } from "@/state/data";
import { readMode } from "@/state/new-chat";
import { useSetting } from "@/state/settings";
import { useStore } from "@/state/store";
import { text } from "@/text";

interface SessionQuestionProps {
  open: boolean;
  /** The key of a conversation. */
  subject: string | null;
  onClose(): void;
}

/** A small question about a conversation from a terminal: who goes on with it here. */
export function SessionQuestion({ open, subject, onClose }: SessionQuestionProps) {
  const ready = useData((data) => data.ready);
  const { session, isLooking, problem, again } = useSession(open ? subject : null);
  // It may end in its terminal while somebody thinks, and the words stay while the dialog fades away.
  const [kept, setKept] = useState<Session>();
  useEffect(() => {
    if (session) setKept(session);
  }, [session]);
  const ended = open && kept && keyOf(kept) === subject ? { ...kept, live: undefined } : undefined;
  const shown = session ?? (open ? ended : kept);
  const words = text.sessions;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={shown?.title ?? words.title}
      description={shown ? <About session={shown} /> : undefined}
    >
      {shown && ready ? (
        <Choice key={keyOf(shown)} session={shown} />
      ) : isLooking || !ready ? (
        <SkeletonRows count={3} className="h-12" />
      ) : problem !== undefined ? (
        <Failure title={text.common.failed} problem={words.failed(problem)} onRetry={again} />
      ) : (
        <Message title={words.gone}>{words.goneText}</Message>
      )}
    </Dialog>
  );
}

/** Where it is, and what goes on there. */
function About({ session }: { session: Session }) {
  const project = useData((data) => data.projects.find(({ id }) => id === session.projectId));
  const now = useNow();
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small">
      {session.live ? (
        <span className="flex items-center gap-1.5">
          <TerminalSign of={session} />
          {text.sessions.inTerminal(text.sessions.live[session.live])}
        </span>
      ) : null}
      <span className="wrap-anywhere">{whereOf(session, project)}</span>
      {session.live === "working" ? null : <span>{ago(session.at, now)}</span>}
    </span>
  );
}

/** The subscription it was begun with comes first, also when it cannot go on, and then those with the most room. */
function candidates(accounts: Account[], { accountId }: Session): Account[] {
  const own = accounts.filter(({ id }) => id === accountId);
  return [...own, ...byRoom(accounts.filter((account) => account.id !== accountId && canGoOn(account)))];
}

/** The same subscription, or another one that remembers it, or at least the one with the most room. */
function firstChoice(accounts: Account[], session: Session): string[] {
  const able = accounts.filter(canGoOn);
  const first =
    able.find(({ id }) => id === session.accountId) ?? able.find((account) => remembers(session, account)) ?? able[0];
  return first ? [first.id] : [];
}

function Choice({ session }: { session: Session }) {
  const accounts = useData((data) => data.accounts);
  const chat = useData((data) => chatOf(session, data.chats));
  const mode = useSetting("mode", readMode);
  const { busy, problem } = useStore(opener.now, (now) => now);
  const openSession = useOpenSession();
  const ordered = useMemo(() => candidates(accounts, session), [accounts, session]);
  const [chosen, setChosen] = useState(() => firstChoice(ordered, session));
  const words = text.sessions;
  useEffect(() => opener.forget(), []);

  const going = ordered.filter(({ id }) => chosen.includes(id));
  const nameOf = ({ provider, name }: Account) =>
    shortName({ provider, accountName: name }, going.map((one) => ({ provider: one.provider, accountName: one.name })));
  const remembering = going.filter((account) => remembers(session, account)).map(nameOf);
  const reading = going.filter((account) => !remembers(session, account)).map(nameOf);
  const isTheSame = !session.live && !chat && chosen.includes(session.accountId);

  const goOn = () => {
    // With nobody named the Mac opens it once, whoever asks and from however many devices.
    const isUsual = !chat && going.length === 1 && going[0]!.id === session.accountId;
    void openSession(session, isUsual ? undefined : going.map(({ id }) => ({ accountId: id, mode })), true);
  };

  if (ordered.length === 0) return <Message title={text.newChat.noAccounts}>{text.newChat.noAccountsText}</Message>;
  return (
    <div className="flex flex-col gap-4">
      <Who accounts={ordered} chosen={chosen} onChange={setChosen} />
      <p className="text-small text-muted-foreground">
        {going.length === 0
          ? words.nobody
          : [
              isTheSame ? words.same : words.stays,
              session.live && remembering.length > 0 ? words.looksOn : undefined,
              remembering.length > 0 ? words.remember(remembering) : undefined,
              reading.length > 0 ? words.read(reading) : undefined,
            ]
              .filter(Boolean)
              .join(" ")}
      </p>
      {problem?.of === keyOf(session) ? (
        <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {problem.words}
        </p>
      ) : null}
      <Button
        variant="primary"
        autoFocus={byKeyboard()}
        disabled={busy !== undefined || going.length === 0}
        onClick={goOn}
        className="md:self-start"
      >
        {busy ? words.going : words.goOn}
      </Button>
    </div>
  );
}
