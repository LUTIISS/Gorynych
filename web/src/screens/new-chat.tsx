import { SquareTerminal } from "lucide-react";
import { type FormEvent, lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "wouter";
import { addTree, createChat, type NewChat } from "@/api/calls";
import { isRefusal, problemText } from "@/api/request";
import type { Account, Check, Mode, Project } from "@/api/types";
import { OtherDraft } from "@/begun/other-draft";
import { chainOfNewChat, isSet } from "@/bounds/bounds";
import { useBoundsHere } from "@/bounds/use-bounds-here";
import { useFirstWords } from "@/bubbles/use-next-words";
import { ModeAnnouncer, ModeButton } from "@/components/mode-button";
import { SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { FolderOffer, useFolderOffers } from "@/context/folder-offer";
import { ChosenFiles } from "@/files/chosen-files";
import { ClipButton } from "@/files/clip-button";
import { DropPlace } from "@/files/drop-place";
import { allThere, way } from "@/files/files";
import { useFiles } from "@/files/use-files";
import { type Settings, suggest } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { newKey } from "@/lib/key";
import { BACK_TAB } from "@/lib/keys";
import { commonMode, nextMode } from "@/lib/modes";
import { accountName } from "@/lib/names";
import { useOverlay } from "@/lib/overlay";
import { typeInto } from "@/lib/type-into";
import { useIsFirst } from "@/meeting/state";
import { mindsBySlash } from "@/mind/by-slash";
import { type Choices, withMinds } from "@/mind/mind";
import { MindAtField, MindsAreNew } from "@/mind/mind-button";
import { subjectOf, useMinds } from "@/mind/subject";
import { useCopies } from "@/project/copy-choice";
import { trees } from "@/project/shelf";
import { useOffer } from "@/pasted/act";
import { PastedCard } from "@/pasted/pasted-card";
import { readUsual } from "@/profile/brought";
import { MemberChoice } from "@/screens/new-chat-members";
import { newBranchOf, PlaceOfChat, useTaskIn } from "@/screens/new-chat-place";
import { SectionLabel } from "@/shell/chat-list";
import { RoomLine } from "@/shell/room-line";
import { ScreenHeader } from "@/shell/screen";
import { Welcome } from "@/shell/welcome";
import { sayFirst } from "@/state/begin-chat";
import { data, putChat, useData } from "@/state/data";
import { keeper, NEW, useDraft } from "@/state/drafts";
import { here } from "@/state/here";
import { isBegun } from "@/state/keeper";
import { editNewChat, inProject, leaveNewChat, newChatDraft, readMode } from "@/state/new-chat";
import { useSetting } from "@/state/settings";
import { useKeysOf, useShortcut } from "@/state/shortcuts";
import { useStore } from "@/state/store";
import { useFollow } from "@/task/follow";
import { taskAddressIn } from "@/task/place";
import { knows } from "@/slash/find";
import { ROOM_FOR_SLASH, SlashButton } from "@/slash/slash-button";
import { useSlash } from "@/slash/use-slash";
import { Dock, GUTTER } from "@/thread/dock";
import { MessageBox } from "@/thread/message-box";
import { CheckChoice, USUAL_ROUNDS } from "@/together/check-choice";
import { withMode } from "@/together/roles";
import { providerNames, text } from "@/text";
import { useVoice } from "@/voice/use-voice";
import { VoiceBar } from "@/voice/voice-bar";
import { VoiceButton } from "@/voice/voice-button";

/** Only for whoever opens the app for the first time. */
const FirstMeeting = lazy(() => import("@/meeting/first-meeting"));

export function NewChatScreen({ home }: { home?: boolean }) {
  const ready = useData((state) => state.ready);
  const isFirst = useIsFirst();
  // Whoever goes to a new chat on purpose gets the form.
  if (home && isFirst) {
    return (
      <Suspense>
        <FirstMeeting />
      </Suspense>
    );
  }
  return (
    <DropPlace>
      <ScreenHeader
        title={text.newChat.title}
        back={home ? undefined : "/"}
        column={{ gutter: GUTTER, width: "max-w-read", inset: "md:ps-2.5" }}
        actions={
          <Button asChild variant="ghost" size="compact" className="shrink-0 max-md:-me-2">
            <Link href="/sessions">
              <SquareTerminal />
              {text.sessions.title}
            </Link>
          </Button>
        }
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
    </DropPlace>
  );
}

/** It stays chosen: should the chat not come to be after that, the next try finds the copy there. */
async function makeCopy(project: Project, branch: string): Promise<string> {
  const tree = await addTree(project.id, branch);
  trees.change(project.id, (all) => [...all.filter(({ path }) => path !== tree.path), tree]);
  editNewChat({ ...inProject(project.id, tree.path), newCopy: undefined });
  return tree.path;
}

function Form() {
  const projects = useData((state) => state.projects);
  const accounts = useData((state) => state.accounts);
  const roles = useData((state) => state.roles);
  const draft = useStore(newChatDraft, (value) => value);
  const [params] = useSearchParams();
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState<"copy" | "chat">();
  const [problem, setProblem] = useState<string>();
  const lastTry = useRef<{ key: string; content: string }>(undefined);
  const hint = useId();

  // The plus at a project in the list means that project, whatever was chosen here before.
  const wanted = params.get("project") ?? undefined;
  const chooseProject = (projectId: string) => {
    // Two projects may be of one repository, and then the working copy that was chosen is one of both. Where it is none, it goes as soon as
    // the list has come. A task that is in the words already stays with the project that was chosen now.
    const { folder, words } = newChatDraft.get();
    editNewChat({ ...inProject(projectId, folder), placedFor: taskAddressIn(words) });
  };
  // A task that was begun stays where it was begun. An empty form begins where the person has come from.
  const at = useStore(here, (project) => project);
  const begunHere = useDraft(NEW);
  const hasBegun = begunHere !== undefined && isBegun(begunHere);
  const isMeant = hasBegun || draft.chosenIn === at;
  const ownProject = isMeant ? draft.projectId : undefined;
  useEffect(() => {
    if (wanted) chooseProject(wanted);
  }, [wanted]);

  const offer = useOffer(draft.words);
  const usual = useSetting("mode", readMode);
  const crew = useSetting("usual", readUsual);
  // Chats are read, not followed: they change all the time, and the form must not change under the hands.
  const suggestion = useMemo(
    () => suggest({ chats: data.get().chats, projects, accounts, roles, usual: crew }, usual, ownProject ?? wanted ?? at),
    [projects, accounts, roles, usual, crew, ownProject, wanted, at],
  );
  const project = projects.find(({ id }) => id === suggestion.projectId);
  const { copies, isKnown } = useCopies(project?.id);
  // One that has been removed meanwhile is no place to work in. Until the list has come, the person is believed.
  const isGone = isKnown && !copies.some(({ path }) => path === draft.folder);
  const folder = isGone || project?.id !== draft.projectId ? undefined : draft.folder;
  const task = useTaskIn(draft.words);
  const branch = newBranchOf(draft, task, copies);
  useEffect(() => {
    // Chosen in passing, and somewhere else since: with the first words it must not come back.
    if (!isMeant && draft.projectId) editNewChat({ projectId: undefined, folder: undefined, chosenIn: undefined });
  }, [isMeant, draft.projectId]);
  useEffect(() => {
    if (hasBegun && !draft.projectId && project) editNewChat(inProject(project.id));
  }, [hasBegun, draft.projectId, project]);
  const chosen = draft.members ?? suggestion.members;
  const members = accounts.filter(({ id, status }) => status === "ready" && chosen[id]);

  const chooseMember = (account: Account, settings: Settings | undefined) => {
    const { [account.id]: _before, ...others } = chosen;
    editNewChat({ members: settings ? { ...others, [account.id]: settings } : others });
  };

  const mode = commonMode(members.map(({ id }) => chosen[id]!.mode));
  const bounds = useBoundsHere(chainOfNewChat(project?.id));
  // Whoever joins does as the others do: the button below the message speaks for all of them.
  const joining: Settings = { mode: mode ?? usual };
  const setMode = (next: Mode) =>
    editNewChat({
      members: Object.fromEntries(Object.entries(chosen).map(([id, settings]) => [id, withMode(settings, next)])),
    });

  // Whoever checks has to be here, and somebody else as well.
  const asked = draft.check === undefined ? suggestion.check : draft.check;
  const check = members.length > 1 && asked && members.some(({ id }) => id === asked.by) ? asked : undefined;
  const setCheck = (next: Check | undefined) => editNewChat({ check: next ?? null });

  const goRound = members.length > 0 ? () => setMode(nextMode(mode)) : undefined;
  const backTab = useKeysOf()("mode") === BACK_TAB;
  useShortcut("mode", goRound);

  const minds = useMinds();
  const subjects = members.map((account) => subjectOf({ id: account.id, name: accountName(account), provider: account.provider, account, own: chosen[account.id]! }, minds));
  const [isMindOpen, setMindOpen] = useState(false);
  useShortcut("mind", members.length > 0 ? () => setMindOpen(true) : undefined);

  // Whoever is signed in from here is wanted here.
  const { name: overlay, subject } = useOverlay();
  const signedIn = overlay === "sign-in" && accounts.some(({ id, status }) => id === subject && status === "ready") ? subject : null;
  useEffect(() => {
    if (signedIn && !chosen[signedIn]) editNewChat({ members: { ...chosen, [signedIn]: joining } });
    // Once, when it happens: after that the person may take the mark away again.
  }, [signedIn]);

  const names = [...members.map(({ provider }) => providerNames[provider]), project?.name ?? ""];
  const write = (words: string) => editNewChat({ words });
  const voice = useVoice({ place: NEW, names, onChange: write, onSubmit: () => void start() });
  const setMinds = (minds: Choices) => editNewChat({ members: withMinds(chosen, minds) });
  const slash = useSlash({
    id: voice.id,
    projectId: project?.id,
    providers: members.map(({ provider }) => provider),
    value: draft.words,
    write,
    own: mindsBySlash(subjects, setMinds, () => setMindOpen(true)),
  });
  const offers = useFolderOffers();
  const files = useFiles(NEW, voice.id, project && offers.take);
  const filesThere = allThere(files.files);

  /** What the person often begins with, as it was put into the field. */
  const taken = useRef<string>(undefined);
  const field = () => document.getElementById(voice.id) as HTMLTextAreaElement | null;
  const first = useFirstWords({
    isEmpty: draft.words === "" && files.files.length === 0 && voice.phase.name === "idle",
    projectId: project?.id,
    onTake({ words }) {
      taken.current = words;
      const box = field();
      if (box) typeInto(box, words, { from: 0, to: 0 }, write);
    },
    onLeave: () => field()?.focus({ preventScroll: true }),
  });
  const isOffered = draft.words.trim() === taken.current && files.files.length === 0;
  const follow = useFollow(draft.words);

  // Whom it is for, or that it was offered, is said when the chat is there. It does not wait for its first files either: it
  // opens, and there one sees how they come.
  const isForAll =
    !check && !isOffered && filesThere !== undefined && members.every(({ provider }) => knows(slash.skill, provider));

  const lacking = !project
    ? text.newChat.needProject
    : branch?.trim() === ""
      ? text.newChat.needBranch
      : members.length === 0
        ? text.newChat.needMember
        : undefined;

  const start = async (event?: FormEvent) => {
    event?.preventDefault();
    if (slash.does(draft.words)) return write("");
    if (!project || lacking || busy) return;
    setProblem(undefined);
    let place = folder;
    if (branch !== undefined) {
      setBusy("copy");
      try {
        place = await makeCopy(project, branch.trim());
      } catch (error) {
        setProblem(problemText(error));
        setBusy(undefined);
        return;
      }
    }
    const words = draft.words.trim();
    const chat: Omit<NewChat, "key"> = {
      projectId: project.id,
      folder: place,
      members: members.map(({ id }) => {
        const { model, effort, mode, role } = chosen[id]!;
        // The part may have been thrown away on another device since it was chosen here.
        return { accountId: id, model, effort, mode, role: roles.some((one) => one.id === role) ? role : undefined };
      }),
      // A task for some of them only is said when the chat is there, because until then nobody in it has a name.
      text: isForAll ? words || undefined : undefined,
      files: isForAll && filesThere.length > 0 ? filesThere.map(({ id }) => id) : undefined,
      bounds: draft.bounds && isSet(draft.bounds) ? draft.bounds : undefined,
    };
    // The same request again keeps its key, so a chat that was created without an answer is not created twice.
    const content = JSON.stringify(chat);
    const key = lastTry.current?.content === content ? lastTry.current.key : newKey();
    lastTry.current = { key, content };
    // Otherwise it is over with its first message, which takes the files along.
    const begun = isForAll ? keeper.offer(NEW) : undefined;
    setBusy("chat");
    try {
      const created = await createChat({ key, ...chat, begun });
      putChat(created);
      const first = { place: NEW, check, words, skill: slash.skill, hasFiles: files.files.length > 0, isOffered };
      if (!isForAll) await sayFirst(created, first);
      else way.letGo(NEW);
      leaveNewChat(begun);
      follow.begun();
      navigate(`/chat/${created.id}`, { replace: true });
    } catch (error) {
      if (begun !== undefined) keeper.withdraw(begun, isRefusal(error));
      setProblem(problemText(error));
      setBusy(undefined);
    }
  };

  return (
    <form onSubmit={start} className="flex min-h-0 flex-1 flex-col">
      <div className={cn("scroller quiet-scrollbar min-h-0 flex-1", GUTTER)}>
        <div className="mx-auto flex max-w-read flex-col gap-4 pt-3 pb-8 md:pt-5">
          <Welcome />
          <PlaceOfChat {...{ draft, task, projects, copies, folder }} chosen={project} onChoose={chooseProject} />
          <section aria-labelledby="who">
            <SectionLabel>
              <span id="who">{text.newChat.members}</span>
            </SectionLabel>
            <MemberChoice
              accounts={accounts}
              chosen={chosen}
              joining={joining}
              mode={mode}
              onChoose={chooseMember}
              checking={
                members.length > 1
                  ? { by: check?.by, set: (id, on) => setCheck(on ? { by: id, rounds: check?.rounds ?? USUAL_ROUNDS } : undefined) }
                  : undefined
              }
            />
          </section>
          {members.length > 1 ? (
            <section aria-labelledby="check">
              <SectionLabel>
                <span id="check">{text.check.title}</span>
              </SectionLabel>
              <div className="rounded-xl border bg-card p-3.5 md:p-4">
                <CheckChoice
                  people={members.map((account) => ({ id: account.id, name: accountName(account) }))}
                  value={check}
                  onChange={setCheck}
                />
              </div>
            </section>
          ) : null}
        </div>
      </div>
      <Dock>
        <RoomLine />
        <MindsAreNew subjects={subjects} onLook={() => setMindOpen(true)} />
        {problem ? (
          <p role="alert" className="rounded-xl bg-danger-tint px-3.5 py-2.5 text-small text-danger">
            {problem}
          </p>
        ) : null}
        {first.list}
        <OtherDraft place={NEW} />
        {follow.line}
        {/* An issue is what a chat may well begin with. Any other link means something else than a message */}
        {offer && offer.kind !== "github" ? <PastedCard offer={offer} onDone={() => write("")} /> : null}
        <div className="relative @container rounded-2xl border bg-card transition-colors duration-150 focus-within:border-input">
          {slash.list}
          {offers.first && project ? <FolderOffer folder={offers.first} project={project} onDone={offers.done} /> : null}
          <ChosenFiles files={files} field={voice.id} />
          <div className="relative">
            <MessageBox
              {...slash.field}
              id={voice.id}
              voice={voice}
              name="message"
              aria-label={text.newChat.placeholder}
              placeholder={text.newChat.placeholder}
              value={draft.words}
              onChange={(words, cursor) => {
                write(words);
                slash.follow(words, cursor);
              }}
              onKey={(event) => slash.field.onKey(event) || first.onKey(event)}
              onSubmit={() => void start()}
              onShiftTab={backTab ? goRound : undefined}
              aria-describedby={(backTab && goRound) || first.isShown ? hint : undefined}
              className={cn("px-3.5 pt-3 pb-2 md:px-4", draft.words === "" && ROOM_FOR_SLASH)}
            />
            <SlashButton slash={slash} isEmpty={draft.words === ""} />
          </div>
          <span id={hint} hidden>
            {backTab && goRound ? text.mode.howToLeave : null} {first.isShown ? text.bubbles.howToReach : null}
          </span>
          <VoiceBar voice={voice} className="flex items-center gap-2 p-2 pt-0 @max-md:gap-0.5 @max-sm:gap-0">
            <ClipButton onFiles={files.take} />
            {members.length > 0 ? <ModeButton mode={mode} onChoose={setMode} crowded bounds={bounds} /> : null}
            <MindAtField
              subjects={subjects}
              onChoose={setMinds}
              isOpen={isMindOpen}
              onOpen={setMindOpen}
              isIcon={lacking !== undefined}
            />
            <ModeAnnouncer mode={members.length > 0 ? mode : undefined} />
            <p className="min-w-0 flex-1 text-small text-muted-foreground not-first:ps-1 first:ps-1.5 md:first:ps-2">{lacking}</p>
            <VoiceButton voice={voice} />
            <Button type="submit" variant="primary" disabled={busy !== undefined || lacking !== undefined} className="@max-xs:px-2">
              {busy === "copy" ? text.trees.creating : busy ? text.newChat.starting : text.newChat.start}
            </Button>
          </VoiceBar>
        </div>
      </Dock>
    </form>
  );
}
