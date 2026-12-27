import { ArrowUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createChat, type NewChat } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Account, Mode } from "@/api/types";
import { chainOfNewChat } from "@/bounds/bounds";
import { useBoundsHere } from "@/bounds/use-bounds-here";
import { ModeAnnouncer, ModeButton } from "@/components/mode-button";
import { ProjectPicker } from "@/components/project-picker";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { ChosenFiles } from "@/files/chosen-files";
import { ClipButton } from "@/files/clip-button";
import { allThere, way } from "@/files/files";
import { useFiles } from "@/files/use-files";
import { lately, type Settings, suggest } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { newKey } from "@/lib/key";
import { BACK_TAB } from "@/lib/keys";
import { commonMode, nextMode } from "@/lib/modes";
import { accountName } from "@/lib/names";
import { withMinds } from "@/mind/mind";
import { MindAtField } from "@/mind/mind-button";
import { subjectOf, useMinds } from "@/mind/subject";
import { readUsual } from "@/profile/brought";
import { sayFirst } from "@/state/begin-chat";
import { data, putChat, useData } from "@/state/data";
import { readMode } from "@/state/new-chat";
import { useSetting } from "@/state/settings";
import { useKeysOf, useShortcut } from "@/state/shortcuts";
import { MessageBox } from "@/thread/message-box";
import { withMode } from "@/together/roles";
import { providerNames, text } from "@/text";
import { useVoice } from "@/voice/use-voice";
import { VoiceBar } from "@/voice/voice-bar";
import { VoiceButton } from "@/voice/voice-button";
import { tellTheApp } from "./app";

/** The files of the slate. Its words stay in this page and go nowhere before they are sent, so a long text that was begun in the app is not touched. */
const SLATE = "slate";

/** A task in one line: the same choices as in the form of a new chat, as they were the last time, and as small as they can be. */
export function NewTask({ turn }: { turn: number }) {
  const projects = useData((data) => data.projects);
  const accounts = useData((data) => data.accounts);
  const roles = useData((data) => data.roles);
  const usual = useSetting("mode", readMode);
  const crew = useSetting("usual", readUsual);
  const [words, setWords] = useState("");
  const [projectId, setProjectId] = useState<string>();
  const [own, setOwn] = useState<Record<string, Settings>>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const lastTry = useRef<{ key: string; content: string }>(undefined);

  // Chats are read, not followed: the choice must not change under the hands. With every opening it is what one has done last.
  const suggestion = useMemo(
    () => suggest({ chats: data.get().chats, projects, accounts, roles, usual: crew }, usual, projectId),
    [projects, accounts, roles, usual, crew, projectId, turn],
  );
  const ordered = useMemo(() => lately(projects, data.get().chats), [projects, turn]);
  const project = projects.find(({ id }) => id === suggestion.projectId);
  const chosen = own ?? suggestion.members;
  const ready = accounts.filter(({ status }) => status === "ready");
  const members = ready.filter(({ id }) => chosen[id]);
  const check = suggestion.check && members.length > 1 && chosen[suggestion.check.by] ? suggestion.check : undefined;
  const mode = commonMode(members.map(({ id }) => chosen[id]!.mode));
  const toggle = ({ id }: Account) => {
    const { [id]: before, ...others } = chosen;
    setOwn(before ? others : { ...others, [id]: { mode: mode ?? usual } });
  };
  // What they may do without asking is seen before the first word is said, as in the form of a new chat.
  const { open: _elsewhere, ...bounds } = useBoundsHere(chainOfNewChat(project?.id));
  const setMode = (next: Mode) =>
    setOwn(Object.fromEntries(Object.entries(chosen).map(([id, settings]) => [id, withMode(settings, next)])));
  const goRound = members.length > 0 ? () => setMode(nextMode(mode)) : undefined;
  const backTab = useKeysOf()("mode") === BACK_TAB;
  useShortcut("mode", goRound);
  const minds = useMinds();
  const subjects = members.map((account) => subjectOf({ id: account.id, name: accountName(account), provider: account.provider, account, own: chosen[account.id]! }, minds));
  const [isMindOpen, setMindOpen] = useState(false);
  useShortcut("mind", members.length > 0 ? () => setMindOpen(true) : undefined);

  const names = [...members.map(({ provider }) => providerNames[provider]), project?.name ?? ""];
  const voice = useVoice({ place: SLATE, names, onChange: setWords, onSubmit: () => void start() });
  const files = useFiles(SLATE, voice.id);
  useEffect(() => {
    const field = document.getElementById(voice.id) as HTMLTextAreaElement | null;
    field?.focus();
  }, [turn, voice.id]);

  const isEmpty = words.trim() === "" && files.files.length === 0;
  const lacking = !project ? text.newChat.needProject : members.length === 0 ? text.newChat.needMember : undefined;

  const start = async () => {
    if (!project || members.length === 0 || busy || isEmpty) return;
    const there = allThere(files.files);
    // Whoever is checked is known only when the chat is there, and files come after it.
    const isForAll = !check && there !== undefined;
    const said = words.trim();
    const chat: Omit<NewChat, "key"> = {
      projectId: project.id,
      members: members.map(({ id }) => {
        const { model, effort, mode, role } = chosen[id]!;
        // The part may have been thrown away since it was chosen here.
        return { accountId: id, model, effort, mode, role: roles.some((one) => one.id === role) ? role : undefined };
      }),
      text: isForAll ? said || undefined : undefined,
      files: isForAll && there.length > 0 ? there.map(({ id }) => id) : undefined,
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
      if (isForAll) way.letGo(SLATE);
      else await sayFirst(created, { place: SLATE, check, words: said, hasFiles: files.files.length > 0 });
      setWords("");
      setOwn(undefined);
      setProjectId(undefined);
      lastTry.current = undefined;
      tellTheApp({ begun: created.id });
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void start();
      }}
      className="@container flex min-h-0 shrink-0 flex-col"
    >
      <ChosenFiles files={files} field={voice.id} />
      <MessageBox
        id={voice.id}
        voice={voice}
        name="message"
        aria-label={text.slate.task}
        placeholder={text.slate.task}
        value={words}
        onChange={setWords}
        onSubmit={() => void start()}
        onShiftTab={backTab ? goRound : undefined}
        className="px-4 pt-3.5 pb-2"
      />
      <VoiceBar voice={voice} className="flex items-center gap-1 p-2 pt-0">
        <ProjectPicker
          projects={ordered}
          chosen={project}
          onChoose={(id) => {
            setProjectId(id);
            setOwn(undefined);
          }}
          onAdd={() => tellTheApp("app")}
          className="w-auto max-w-36 shrink gap-1.5 border-transparent bg-transparent px-2 text-small hover:bg-hover md:px-2"
        />
        <span role="group" aria-label={text.newChat.members} className="flex shrink-0">
          {ready.map((account) => (
            <Tip key={account.id} label={accountName(account)}>
              <button
                type="button"
                aria-label={accountName(account)}
                aria-pressed={chosen[account.id] !== undefined}
                onClick={() => toggle(account)}
                className="group/one flex size-control items-center justify-center rounded-full"
              >
                {/* Whoever works on it stands on a ground, and the others wait at the edge */}
                <span
                  className={cn(
                    "flex size-7 items-center justify-center rounded-full border transition-colors duration-150 group-hover/one:border-input",
                    "group-aria-pressed/one:bg-raised group-not-aria-pressed/one:border-dashed group-not-aria-pressed/one:[&>svg]:opacity-50",
                  )}
                >
                  <ProviderMark provider={account.provider} />
                </span>
              </button>
            </Tip>
          ))}
        </span>
        {members.length > 0 ? <ModeButton mode={mode} onChoose={setMode} crowded bounds={bounds} /> : null}
        <MindAtField
          subjects={subjects}
          onChoose={(minds) => setOwn(withMinds(chosen, minds))}
          isOpen={isMindOpen}
          onOpen={setMindOpen}
          isIcon
        />
        <ModeAnnouncer mode={members.length > 0 ? mode : undefined} />
        <span className="flex-1" />
        <ClipButton onFiles={files.take} />
        {isEmpty ? (
          <VoiceButton voice={voice} />
        ) : (
          <Button type="submit" variant="primary" size="icon" className="rounded-full" aria-label={text.newChat.start} title={text.newChat.start} disabled={busy || lacking !== undefined}>
            <ArrowUp />
          </Button>
        )}
      </VoiceBar>
      {problem || (lacking && !isEmpty) ? (
        <p role="alert" className="px-4 pb-3 text-small text-danger">
          {problem ?? lacking}
        </p>
      ) : null}
    </form>
  );
}
