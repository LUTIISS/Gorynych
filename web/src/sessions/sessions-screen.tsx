import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useLocation } from "wouter";
import type { Provider, Session, Sessions } from "@/api/types";
import { Failure, Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { useAddress, useWords } from "@/lib/address";
import { lately } from "@/lib/chats";
import { useNow } from "@/lib/hooks";
import { accountName } from "@/lib/names";
import { useOverlay } from "@/lib/overlay";
import { dayName } from "@/lib/time";
import { useSlow } from "@/lib/use-slow";
import { useStill } from "@/lib/use-still";
import { chatAddress } from "@/lib/windows";
import { LinesToCome, type SessionActs, SessionLine } from "@/sessions/session-line";
import { byDay, filterSessions, inPlace, keyOf, type Wanted } from "@/sessions/sessions";
import { chatOf, opener, useSessions } from "@/sessions/shelf";
import { useOpenSession } from "@/sessions/use-open";
import { canGoOn } from "@/sessions/who";
import { SectionLabel } from "@/shell/chat-list";
import { Screen } from "@/shell/screen";
import { data, useData } from "@/state/data";
import { useStore } from "@/state/store";
import { providerNames, text } from "@/text";

const programs = Object.keys(providerNames) as Provider[];

/** Everything that was begun with `claude`, `codex` or `agy` in a terminal. One press, and it goes on here. */
export function SessionsScreen() {
  const ready = useData((data) => data.ready);
  const projects = useData((data) => data.projects);
  const { get, set } = useAddress();
  const keepWords = useCallback((q: string) => set({ q }), [set]);
  const [words, setWords] = useWords(get("q") ?? "", keepWords);
  const provider = programs.find((one) => one === get("program"));
  const project = projects.find(({ id }) => id === get("project"));
  const { sessions, problems, isWhole, isLoading, problem, again } = useSessions(project?.id);
  const isSlow = useSlow(isLoading);
  const wanted = useMemo<Wanted>(() => ({ words, provider, projectId: project?.id }), [words, provider, project]);
  const found = useMemo(() => filterSessions(sessions, wanted, projects), [sessions, wanted, projects]);
  const isFiltered = words.trim() !== "" || provider !== undefined;
  const reset = () => {
    setWords("");
    set({ q: undefined, program: undefined, project: undefined });
  };

  const nothing = isWhole && found.length === 0;
  return (
    <Screen title={text.sessions.title} back="/">
      {ready && (sessions.length > 0 || project || !isWhole) ? (
        <Choices
          words={words}
          provider={provider}
          projectId={project?.id}
          onWords={setWords}
          onChange={set}
          onReset={isFiltered || project ? reset : undefined}
        />
      ) : null}
      <Silent problems={problems.filter((one) => !provider || one.provider === provider)} onRetry={again} />
      {ready ? <Lines sessions={found} words={words} /> : null}
      {!isWhole && isLoading ? (
        <div className="-mx-2.5 pt-3">
          <p role="status" className="min-h-9 px-2.5 py-2 text-small text-muted-foreground">
            {isSlow ? text.sessions.asking : null}
          </p>
          <LinesToCome count={found.length > 0 ? 3 : 6} />
        </div>
      ) : null}
      {problem !== undefined && !isLoading ? (
        <Failure title={text.common.failed} problem={text.sessions.failed(problem)} onRetry={again} className="pt-4" />
      ) : null}
      {nothing ? (
        sessions.length === 0 && !isFiltered ? (
          <Message title={project ? text.sessions.emptyOf(project.name) : text.sessions.empty} className="pt-4">
            {text.sessions.emptyText}
          </Message>
        ) : (
          <Message title={text.chats.nothing} action={<Button onClick={reset}>{text.chats.reset}</Button>} className="pt-4" />
        )
      ) : null}
    </Screen>
  );
}

/** Radix wants a value for every option, and "no matter which" is one of them. */
const ANY = "any";

interface ChoicesProps extends Wanted {
  onWords(words: string): void;
  onChange(changes: Record<string, string | undefined>): void;
  onReset?: () => void;
}

function Choices({ words = "", provider, projectId, onWords, onChange, onReset }: ChoicesProps) {
  const projects = useData((data) => data.projects);
  // Read, not followed: the order must not change while somebody looks for a name in it.
  const ordered = useMemo(() => lately(projects, data.get().chats), [projects]);
  const choose = (name: string) => (value: string) => onChange({ [name]: value === ANY ? undefined : value });
  return (
    <div role="search" aria-label={text.chats.filters} className="mb-1 flex flex-wrap items-center gap-2">
      <SearchField label={text.sessions.words} value={words} onChange={onWords} className="basis-full sm:basis-popup sm:grow" />
      <Select
        label={text.sessions.program}
        value={provider ?? ANY}
        options={[
          { value: ANY, label: text.sessions.anyProgram },
          ...programs.map((value) => ({ value, label: providerNames[value] })),
        ]}
        onChange={choose("program")}
        className="w-auto min-w-0 flex-1 basis-32"
      />
      <Select
        label={text.chats.project}
        value={projectId ?? ANY}
        options={[
          { value: ANY, label: text.chats.allProjects },
          ...ordered.map(({ id, name }) => ({ value: id, label: name })),
        ]}
        onChange={choose("project")}
        className="w-auto min-w-0 flex-1 basis-32"
      />
      {onReset ? (
        <Button variant="ghost" size="compact" onClick={onReset}>
          {text.chats.reset}
        </Button>
      ) : null}
    </div>
  );
}

/** A program that could not be asked. What the others have told is there all the same. */
function Silent({ problems, onRetry }: { problems: Sessions["problems"]; onRetry(): void }) {
  const accounts = useData((data) => data.accounts);
  if (problems.length === 0) return null;
  const nameOf = ({ provider, accountId }: Sessions["problems"][number]) => {
    const all = accounts.filter((account) => account.provider === provider);
    const own = all.find(({ id }) => id === accountId);
    return own && all.length > 1 ? accountName(own) : providerNames[provider];
  };
  return (
    <div className="mt-3 flex items-center gap-2 rounded-xl border bg-card py-1.5 ps-4 pe-2 text-small text-soft-foreground">
      <div role="status" className="min-w-0 flex-1 wrap-anywhere">
        {problems.map((one) => (
          <p key={one.accountId}>{text.sessions.silent(nameOf(one), one.problem)}</p>
        ))}
      </div>
      <Button size="compact" onClick={onRetry}>
        {text.common.retry}
      </Button>
    </div>
  );
}

function useActs(): SessionActs {
  const [, navigate] = useLocation();
  const { open: ask } = useOverlay();
  const openSession = useOpenSession();
  const choose = (session: Session) => ask("session", keyOf(session));
  // What a terminal is using goes on there as well, and that wants a word first. And whoever has begun it may have signed out.
  const isToAsk = ({ live, accountId }: Session) => {
    const account = data.get().accounts.find(({ id }) => id === accountId);
    return live !== undefined || !account || !canGoOn(account);
  };
  const latest = useRef<SessionActs>(undefined);
  useLayoutEffect(() => {
    latest.current = {
      open: (session) => (isToAsk(session) ? choose(session) : void openSession(session)),
      toChat: ({ id }) => navigate(chatAddress(id), { state: { fromList: true } }),
      choose,
    };
  });
  return useMemo(
    () => ({
      open: (session) => latest.current?.open(session),
      toChat: (chat) => latest.current?.toChat(chat),
      choose: (session) => latest.current?.choose(session),
    }),
    [],
  );
}

function Lines({ sessions, words }: { sessions: Session[]; words: string }) {
  const projects = useData((data) => data.projects);
  const chats = useData((data) => data.chats);
  const accounts = useData((data) => data.accounts);
  const { busy, problem } = useStore(opener.now, (now) => now);
  const acts = useActs();
  const now = useNow();
  const { still, hands } = useStill(useMemo(() => byDay(sessions), [sessions]), inPlace);
  const { live, days } = still;
  useEffect(() => opener.forget(), []);

  const lines = (some: Session[]) => (
    <ul>
      {some.map((session) => {
        const key = keyOf(session);
        const chat = chatOf(session, chats);
        const account = accounts.find(({ id }) => id === session.accountId);
        return (
          <SessionLine
            key={key}
            session={session}
            project={projects.find(({ id }) => id === session.projectId)}
            account={account?.own ? undefined : account}
            chat={chat}
            words={words}
            isOpening={busy === key}
            problem={problem?.of === key ? problem.words : undefined}
            acts={acts}
          />
        );
      })}
    </ul>
  );
  return (
    <div data-chats {...hands} className="-mx-2.5 flex flex-col gap-3 pt-2 empty:hidden">
      {live.length > 0 ? (
        <section>
          <SectionLabel>{text.sessions.openNow}</SectionLabel>
          {lines(live)}
        </section>
      ) : null}
      {days.map(({ at, sessions }) => (
        <section key={dayName(at, now)}>
          <SectionLabel>{dayName(at, now)}</SectionLabel>
          {lines(sessions)}
        </section>
      ))}
    </div>
  );
}
