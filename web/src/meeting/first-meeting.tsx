import { FolderPlus } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { addProject, createChat, refreshAccount } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Account, AccountStatus, Provider } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { nameOf } from "@/folders/paths";
import type { Posture } from "@/heads/postures";
import { cn } from "@/lib/cn";
import { useMedia, WIDE } from "@/lib/hooks";
import { newKey } from "@/lib/key";
import { useOverlay } from "@/lib/overlay";
import { useSessions } from "@/sessions/shelf";
import { ScreenHeader } from "@/shell/screen";
import { data, putChat, putProject, useData } from "@/state/data";
import { editNewChat, leaveNewChat, newChatDraft, readMode } from "@/state/new-chat";
import { showNotice } from "@/state/notice";
import { setSettings, setting, useSetting } from "@/state/settings";
import { useStore } from "@/state/store";
import { GUTTER } from "@/thread/dock";
import { MessageBox } from "@/thread/message-box";
import { providerNames, text } from "@/text";
import { foldersToBegin, placeOf } from "./folders";
import { Head } from "./head";
import { type Program, programsOf, teamOf } from "./programs";
import { DONE, endMeeting, goesOn } from "./state";

const pages: Record<Provider, string> = {
  claude: "https://claude.com/product/claude-code",
  codex: "https://openai.com/codex/",
  antigravity: "https://antigravity.google/",
};

/**
 * What whoever opens the app for the first time sees instead of an empty form: who of their programs is there, where to work, and a
 * first question that is written already. Three presses, and it is an ordinary chat. One can leave at any moment, and it does not come back.
 */
export default function FirstMeeting() {
  const words = text.meeting;
  const accounts = useData((data) => data.accounts);
  const projects = useData((data) => data.projects);
  // Whoever takes another folder in the dialog makes a project of it, and the dialog puts that into the form of a new chat.
  const taken = useStore(newChatDraft, ({ projectId }) => projects.find(({ id }) => id === projectId)?.path);
  const team = teamOf(accounts);
  const [folder, setFolder] = useState<string>();
  useEffect(() => {
    goesOn.set(true);
    return () => goesOn.set(false);
  }, []);
  useEffect(() => {
    if (taken) setFolder(taken);
  }, [taken]);
  const chooseAgain = () => {
    // The same one can be taken once more.
    editNewChat({ projectId: undefined });
    setFolder(undefined);
  };

  return (
    <>
      <ScreenHeader
        title={words.title}
        column={{ gutter: GUTTER, width: "max-w-read", inset: "md:ps-2.5" }}
        actions={
          <Button variant="ghost" size="compact" className="max-md:-me-2" onClick={endMeeting}>
            {words.skip}
          </Button>
        }
      />
      <div className={cn("scroller quiet-scrollbar min-h-0 flex-1", GUTTER)}>
        <div className="mx-auto flex max-w-read flex-col gap-10 pt-8 pb-12 md:gap-12 md:pt-14">
          {folder && team.length > 0 ? (
            <Ask team={team} folder={folder} onOther={chooseAgain} />
          ) : (
            <Gather programs={programsOf(accounts)} isEnough={team.length > 0} onChoose={setFolder} />
          )}
        </div>
      </div>
    </>
  );
}

function Part({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-heading font-semibold text-balance">
        {title}
      </h2>
      {lead ? <p className="mt-1 text-pretty text-muted-foreground">{lead}</p> : null}
      {children}
    </section>
  );
}

interface GatherProps {
  programs: Program[];
  /** One of them can answer, so there is somebody to work with. */
  isEnough: boolean;
  onChoose(folder: string): void;
}

function Gather({ programs, isEnough, onChoose }: GatherProps) {
  const words = text.meeting;
  // They look where the person leads: down to the folders, as long as the pointer is there.
  const [isBelow, setBelow] = useState(false);
  const { open } = useOverlay();
  return (
    <>
      <Part title={words.who} lead={words.whoLead}>
        <ul className="mt-8 grid grid-cols-3">
          {programs.map((program, place) => (
            <ProgramColumn key={program.provider} program={program} place={place} looksDown={isBelow} />
          ))}
        </ul>
      </Part>
      <div onPointerEnter={() => setBelow(true)} onPointerLeave={() => setBelow(false)}>
        {isEnough ? <Where onChoose={onChoose} /> : <p className="text-pretty text-muted-foreground">{words.nobody}</p>}
      </div>
      {/* Whoever has worked with him on another Mac brings their ways along, and he is theirs before the first word */}
      <Button variant="ghost" className="-ms-3 self-start text-muted-foreground" onClick={() => open("profile")}>
        {text.profile.haveOne}
      </Button>
    </>
  );
}

const quiet: Record<AccountStatus, Posture> = {
  ready: "straight",
  checking: "up",
  problem: "spent",
  signed_out: "straight",
  not_installed: "straight",
};

function ProgramColumn({ program, place, looksDown }: { program: Program; place: number; looksDown: boolean }) {
  const words = text.meeting;
  const overlay = useOverlay();
  const { provider, account, status } = program;
  const checkAgain = (account: Account) =>
    void refreshAccount(account.id).catch((error: unknown) => showNotice(text.accounts.checkFailed(problemText(error))));
  return (
    <li className="flex min-w-0 flex-col items-center text-center">
      <Head
        provider={provider}
        status={status}
        posture={status === "ready" && looksDown ? "bowed" : quiet[status]}
        place={place}
        className="h-20 w-full border-b md:h-24"
      />
      <p className="mt-3 flex max-w-full items-center gap-1.5 font-medium">
        <ProviderMark provider={provider} className="size-4 max-sm:hidden" />
        <span className="truncate">{providerNames[provider]}</span>
      </p>
      <p className="text-small text-muted-foreground">{words.states[status]}</p>
      {status === "signed_out" && account ? (
        <Button size="compact" className="mt-2" onClick={() => overlay.open("sign-in", account.id)}>
          {text.accounts.signIn}
        </Button>
      ) : null}
      {status === "not_installed" ? (
        <Button asChild size="compact" className="mt-2">
          <a href={pages[provider]} target="_blank" rel="noreferrer">
            {words.install}
          </a>
        </Button>
      ) : null}
      {(status === "not_installed" || status === "problem") && account ? (
        <Button variant="ghost" size="compact" className="mt-1" onClick={() => checkAgain(account)}>
          {text.accounts.check}
        </Button>
      ) : null}
    </li>
  );
}

/** Where the person has worked with them already is one press away. */
function Where({ onChoose }: { onChoose(folder: string): void }) {
  const words = text.meeting;
  const overlay = useOverlay();
  const { sessions, isWhole, problem } = useSessions(undefined);
  const folders = useMemo(() => foldersToBegin(sessions), [sessions]);
  const isLooking = folders.length === 0 && !isWhole && !problem;
  return (
    <Part title={words.where} lead={folders.length > 0 ? words.whereKnown : words.whereNew}>
      {isLooking ? <SkeletonRows count={3} className="mt-4 h-12 rounded-xl" /> : null}
      {folders.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-2">
          {folders.map((folder) => (
            <li key={folder}>
              <button
                type="button"
                onClick={() => onChoose(folder)}
                className="flex min-h-control w-full items-baseline gap-3 rounded-xl border bg-card px-4 py-3 text-start transition-colors duration-150 hover:border-input active:border-input"
              >
                <span className="min-w-0 truncate font-medium">{nameOf(folder)}</span>
                <span className="ms-auto min-w-0 shrink-[2] truncate text-small text-muted-foreground">{placeOf(folder)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Button variant={folders.length > 0 ? "ghost" : "primary"} className={cn("mt-3", folders.length > 0 && "-ms-1")} onClick={() => overlay.open("folders")}>
        <FolderPlus />
        {folders.length > 0 ? words.other : words.choose}
      </Button>
    </Part>
  );
}

function Ask({ team, folder, onOther }: { team: Account[]; folder: string; onOther(): void }) {
  const words = text.meeting;
  const [question, setQuestion] = useState<string>(words.question);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const mode = useSetting("mode", readMode);
  const isWide = useMedia(WIDE);
  const [, navigate] = useLocation();
  const field = useId();
  // Whoever has a question of their own only has to type it. A finger has no focus yet, and gets no keyboard over the page.
  useEffect(() => {
    const box = document.getElementById(field) as HTMLTextAreaElement | null;
    if (box === document.activeElement) box?.select();
  }, [field]);
  /** The same question again keeps its key, so a chat that was begun without an answer is not begun twice. */
  const last = useRef<{ content: string; key: string }>(undefined);

  const start = async (event?: FormEvent) => {
    event?.preventDefault();
    const said = question.trim();
    if (busy || said === "") return;
    setBusy(true);
    setProblem(undefined);
    try {
      const known = data.get().projects.find(({ path }) => path === folder);
      const project = known ?? (await addProject(folder));
      if (!known) putProject(project);
      const chat = { projectId: project.id, text: said, members: team.map(({ id }) => ({ accountId: id, mode })) };
      const content = JSON.stringify(chat);
      if (last.current?.content !== content) last.current = { content, key: newKey() };
      const created = await createChat({ key: last.current.key, ...chat });
      putChat(created);
      // He takes his place there, if nobody has chosen before. Without room for him there is nobody to introduce.
      const isOpen = setting("companion", (value) => value === undefined || value === null);
      void setSettings({ meeting: isWide ? created.id : DONE, ...(isOpen && { companion: "gorynych" }) });
      leaveNewChat();
      navigate(`/chat/${created.id}`, { replace: true });
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  const names = team.map(({ provider }) => providerNames[provider]);
  return (
    <Part title={words.ask(names)} lead={words.askLead(names.length, nameOf(folder))}>
      <form onSubmit={start} className="relative mt-16 rounded-2xl border bg-card transition-colors duration-150 focus-within:border-input md:mt-20">
        <span className="absolute end-4 bottom-full flex gap-1 md:end-6">
          {team.map(({ provider }, place) => (
            <Head key={provider} provider={provider} posture={place % 2 ? "bowed" : "straight"} place={place} className="h-12 w-14 md:h-14 md:w-16" />
          ))}
        </span>
        <MessageBox
          id={field}
          name="message"
          aria-label={words.field}
          value={question}
          onChange={setQuestion}
          onSubmit={() => void start()}
          className="px-3.5 pt-3 pb-2 md:px-4"
        />
        <div className="flex flex-wrap items-center gap-2 p-2">
          <ul className="flex min-w-0 flex-1 flex-wrap gap-1.5 ps-1">
            {team.map(({ provider }) => (
              <li key={provider} className="flex items-center gap-1.5 rounded-full bg-raised px-3 py-1.5 text-small">
                <ProviderMark provider={provider} className="size-3.5" />
                {providerNames[provider]}
              </li>
            ))}
          </ul>
          <Button type="submit" variant="primary" disabled={busy || question.trim() === ""}>
            {busy ? words.sending : words.send}
          </Button>
        </div>
      </form>
      {problem ? (
        <p role="alert" className="mt-3 rounded-xl bg-danger-tint px-3.5 py-2.5 text-small text-danger">
          {problem}
        </p>
      ) : null}
      <Button variant="ghost" className="mt-3 -ms-1" disabled={busy} onClick={onOther}>
        {words.other}
      </Button>
    </Part>
  );
}
