import { FolderPlus } from "lucide-react";
import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import { createChat, type NewChat } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Account, Mode, Project } from "@/api/types";
import { ModeAnnouncer, ModeButton } from "@/components/mode-button";
import { ProjectPicker } from "@/components/project-picker";
import { Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { lately, type Settings, suggest } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { newKey } from "@/lib/key";
import { BACK_TAB } from "@/lib/keys";
import { commonMode, nextMode } from "@/lib/modes";
import { useOverlay } from "@/lib/overlay";
import { MemberChoice } from "@/screens/new-chat-members";
import { SectionLabel } from "@/shell/chat-list";
import { ScreenHeader } from "@/shell/screen";
import { data, putChat, useData } from "@/state/data";
import { editNewChat, emptyDraft, newChatDraft, readMode } from "@/state/new-chat";
import { useSetting } from "@/state/settings";
import { useKeysOf, useShortcut } from "@/state/shortcuts";
import { useStore } from "@/state/store";
import { Dock, GUTTER } from "@/thread/dock";
import { MessageBox } from "@/thread/message-box";
import { providerNames, text } from "@/text";
import { NEW } from "@/voice/speech";
import { useVoice } from "@/voice/use-voice";
import { VoiceBar } from "@/voice/voice-bar";
import { VoiceButton } from "@/voice/voice-button";

export function NewChatScreen({ home }: { home?: boolean }) {
  const ready = useData((state) => state.ready);
  return (
    <>
      <ScreenHeader
        title={text.newChat.title}
        back={home ? undefined : "/"}
        column={{ gutter: GUTTER, width: "max-w-read", inset: "md:ps-2.5" }}
      />
      {ready ? (
        <Form />
      ) : (
        <div className={cn("flex-1 pt-12", GUTTER)}>
          <div className="mx-auto max-w-read">
            <SkeletonRows count={4} className="h-16 rounded-xl" />
          </div>
        </div>
      )}
    </>
  );
}

function Form() {
  const projects = useData((state) => state.projects);
  const accounts = useData((state) => state.accounts);
  const draft = useStore(newChatDraft, (value) => value);
  const [params] = useSearchParams();
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const lastTry = useRef<{ key: string; content: string }>(undefined);
  const hint = useId();

  // The plus at a project in the list means that project, whatever was chosen here before.
  const wanted = params.get("project") ?? undefined;
  useEffect(() => {
    if (wanted) editNewChat({ projectId: wanted });
  }, [wanted]);

  const usual = useSetting("mode", readMode);
  // Chats are read, not followed: they change all the time, and the form must not change under the hands.
  const suggestion = useMemo(
    () => suggest(data.get().chats, projects, accounts, usual, draft.projectId ?? wanted),
    [projects, accounts, usual, draft.projectId, wanted],
  );
  const project = projects.find(({ id }) => id === suggestion.projectId);
  const chosen = draft.members ?? suggestion.members;
  const members = accounts.filter(({ id, status }) => status === "ready" && chosen[id]);

  const chooseMember = (account: Account, settings: Settings | undefined) => {
    const { [account.id]: _before, ...others } = chosen;
    editNewChat({ members: settings ? { ...others, [account.id]: settings } : others });
  };

  const mode = commonMode(members.map(({ id }) => chosen[id]!.mode));
  // Whoever joins does as the others do: the button below the message speaks for all of them.
  const joining: Settings = { mode: mode ?? usual };
  const setMode = (next: Mode) =>
    editNewChat({
      members: Object.fromEntries(Object.entries(chosen).map(([id, settings]) => [id, { ...settings, mode: next }])),
    });

  const goRound = members.length > 0 ? () => setMode(nextMode(mode)) : undefined;
  const backTab = useKeysOf()("mode") === BACK_TAB;
  useShortcut("mode", goRound);

  // Whoever is signed in from here is wanted here.
  const { name: overlay, subject } = useOverlay();
  const signedIn = overlay === "sign-in" && accounts.some(({ id, status }) => id === subject && status === "ready") ? subject : null;
  useEffect(() => {
    if (signedIn && !chosen[signedIn]) editNewChat({ members: { ...chosen, [signedIn]: joining } });
    // Once, when it happens: after that the person may take the mark away again.
  }, [signedIn]);

  const lacking = !project ? text.newChat.needProject : members.length === 0 ? text.newChat.needMember : undefined;

  const start = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!project || members.length === 0 || busy) return;
    const chat: Omit<NewChat, "key"> = {
      projectId: project.id,
      members: members.map(({ id }) => ({ accountId: id, ...chosen[id] })),
      text: draft.words.trim() || undefined,
    };
    // The same request again keeps its key, so a chat that was created without an answer is not created twice.
    const content = JSON.stringify(chat);
    const key = lastTry.current?.content === content ? lastTry.current.key : newKey();
    lastTry.current = { key, content };
    setBusy(true);
    setProblem(undefined);
    try {
      const created = await createChat({ key, ...chat });
      putChat(created);
      newChatDraft.set(emptyDraft);
      navigate(`/chat/${created.id}`, { replace: true });
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  const names = [...members.map(({ provider }) => providerNames[provider]), project?.name ?? ""];
  const voice = useVoice({ place: NEW, names, onChange: (words) => editNewChat({ words }), onSubmit: start });

  return (
    <form onSubmit={start} className="flex min-h-0 flex-1 flex-col">
      <div className={cn("scroller quiet-scrollbar min-h-0 flex-1", GUTTER)}>
        <div className="mx-auto flex max-w-read flex-col gap-4 pt-3 pb-8 md:pt-5">
          <ProjectChoice projects={projects} chosen={project} onChoose={(projectId) => editNewChat({ projectId })} />
          <section aria-labelledby="who">
            <SectionLabel>
              <span id="who">{text.newChat.members}</span>
            </SectionLabel>
            <MemberChoice accounts={accounts} chosen={chosen} joining={joining} onChoose={chooseMember} />
          </section>
        </div>
      </div>
      <Dock>
        {problem ? (
          <p role="alert" className="rounded-xl bg-danger-tint px-3.5 py-2.5 text-small text-danger">
            {problem}
          </p>
        ) : null}
        <div className="@container rounded-2xl border bg-card transition-colors duration-150 focus-within:border-input">
          <MessageBox
            id={voice.id}
            name="message"
            aria-label={text.newChat.placeholder}
            placeholder={text.newChat.placeholder}
            value={draft.words}
            onChange={(words) => editNewChat({ words })}
            onSubmit={start}
            onShiftTab={backTab ? goRound : undefined}
            aria-describedby={backTab && goRound ? hint : undefined}
            className="px-3.5 pt-3 pb-2 md:px-4"
          />
          <span id={hint} hidden>
            {text.mode.howToLeave}
          </span>
          <VoiceBar voice={voice} className="flex items-center gap-2 p-2 pt-0">
            {members.length > 0 ? <ModeButton mode={mode} onChoose={setMode} crowded={lacking !== undefined} /> : null}
            <ModeAnnouncer mode={members.length > 0 ? mode : undefined} />
            <p className="min-w-0 flex-1 text-small text-muted-foreground not-first:ps-1 first:ps-1.5 md:first:ps-2">{lacking}</p>
            <VoiceButton voice={voice} />
            <Button type="submit" variant="primary" disabled={busy || lacking !== undefined}>
              {busy ? text.newChat.starting : text.newChat.start}
            </Button>
          </VoiceBar>
        </div>
      </Dock>
    </form>
  );
}

interface ProjectChoiceProps {
  projects: Project[];
  chosen: Project | undefined;
  onChoose(id: string): void;
}

function ProjectChoice({ projects, chosen, onChoose }: ProjectChoiceProps) {
  const overlay = useOverlay();
  const add = () => overlay.open("folders");
  // Read, not followed: the order must not change while somebody looks for a name in it.
  const ordered = useMemo(() => lately(projects, data.get().chats), [projects]);
  return (
    <section>
      <SectionLabel>{text.newChat.project}</SectionLabel>
      {projects.length === 0 ? (
        <Message
          title={text.newChat.noProjects}
          action={
            <Button variant="primary" onClick={add}>
              <FolderPlus />
              {text.newChat.addProject}
            </Button>
          }
          className="rounded-xl border bg-card p-3.5 md:p-4"
        >
          {text.newChat.noProjectsText}
        </Message>
      ) : (
        <ProjectPicker projects={ordered} chosen={chosen} onChoose={onChoose} onAdd={add} />
      )}
    </section>
  );
}
