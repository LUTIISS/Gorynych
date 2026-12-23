import { Check, FolderPlus } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "wouter";
import { createChat, type NewChat } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Account, Project } from "@/api/types";
import { MemberSettings } from "@/components/member-settings";
import { ProviderMark } from "@/components/provider-mark";
import { Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { Select } from "@/components/ui/select";
import { type Settings, type Suggestion, suggest } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { newKey } from "@/lib/key";
import { percentOf, tightest } from "@/lib/limits";
import { accountLabel } from "@/lib/names";
import { useOverlay } from "@/lib/overlay";
import { shortPath } from "@/lib/path";
import { SectionLabel } from "@/shell/chat-list";
import { ScreenHeader } from "@/shell/screen";
import { data, putChat, useData } from "@/state/data";
import { editNewChat, emptyDraft, newChatDraft } from "@/state/new-chat";
import { useStore } from "@/state/store";
import { Dock, GUTTER } from "@/thread/dock";
import { MessageBox } from "@/thread/message-box";
import { accountStatusNames, providerNames, text } from "@/text";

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

  // The plus at a project in the list means that project, whatever was chosen here before.
  const wanted = params.get("project") ?? undefined;
  useEffect(() => {
    if (wanted) editNewChat({ projectId: wanted });
  }, [wanted]);

  // Chats are read, not followed: they change all the time, and the form must not change under the hands.
  const suggestion = useMemo(
    () => suggest(data.get().chats, projects, accounts, draft.projectId ?? wanted),
    [projects, accounts, draft.projectId, wanted],
  );
  const project = projects.find(({ id }) => id === suggestion.projectId);
  const chosen = draft.members ?? suggestion.members;
  const members = accounts.filter(({ id, status }) => status === "ready" && chosen[id]);

  const chooseMember = (account: Account, settings: Settings | undefined) => {
    const { [account.id]: _before, ...others } = chosen;
    editNewChat({ members: settings ? { ...others, [account.id]: settings } : others });
  };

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

  return (
    <form onSubmit={start} className="flex min-h-0 flex-1 flex-col">
      <div className={cn("scroller quiet-scrollbar min-h-0 flex-1", GUTTER)}>
        <div className="mx-auto flex max-w-read flex-col gap-4 pt-3 pb-8 md:pt-5">
          <ProjectChoice projects={projects} chosen={project} onChoose={(projectId) => editNewChat({ projectId })} />
          <section aria-labelledby="who">
            <SectionLabel>
              <span id="who">{text.newChat.members}</span>
            </SectionLabel>
            <MemberChoice accounts={accounts} chosen={chosen} onChoose={chooseMember} />
          </section>
        </div>
      </div>
      <Dock>
        {problem ? (
          <p role="alert" className="rounded-xl bg-danger-tint px-3.5 py-2.5 text-small text-danger">
            {problem}
          </p>
        ) : null}
        <div className="rounded-2xl border border-input bg-card transition-colors duration-150 focus-within:border-ring">
          <MessageBox
            name="message"
            aria-label={text.newChat.placeholder}
            placeholder={text.newChat.placeholder}
            value={draft.words}
            onChange={(words) => editNewChat({ words })}
            onSubmit={start}
            className="px-3.5 pt-3 pb-2 md:px-4"
          />
          <div className="flex items-center justify-end gap-3 p-2 ps-3.5 pt-0 md:ps-4">
            {lacking ? <p className="min-w-0 flex-1 text-small text-muted-foreground">{lacking}</p> : null}
            <Button type="submit" variant="primary" disabled={busy || lacking !== undefined}>
              {busy ? text.newChat.starting : text.newChat.start}
            </Button>
          </div>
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
        <div className="flex items-center gap-2">
          <Select
            label={text.newChat.project}
            value={chosen?.id}
            placeholder={text.newChat.chooseProject}
            options={projects.map(({ id, name, path }) => ({ value: id, label: name, hint: shortPath(path) }))}
            onChange={onChoose}
            className="flex-1 bg-card px-3.5 text-body md:px-4"
          />
          <Button onClick={add} aria-label={text.newChat.addProject} className="max-md:size-control max-md:p-0">
            <FolderPlus />
            <span className="max-md:hidden">{text.newChat.addProject}</span>
          </Button>
        </div>
      )}
    </section>
  );
}

interface MemberChoiceProps {
  accounts: Account[];
  chosen: Suggestion["members"];
  onChoose(account: Account, settings: Settings | undefined): void;
}

function MemberChoice({ accounts, chosen, onChoose }: MemberChoiceProps) {
  const possible = accounts.filter(({ status }) => status !== "not_installed");
  if (possible.length === 0) {
    return (
      <Message
        title={text.newChat.noAccounts}
        action={
          <Button asChild>
            <Link href="/accounts">{text.nav.accounts}</Link>
          </Button>
        }
        className="rounded-xl border bg-card p-3.5 md:p-4"
      >
        {text.newChat.noAccountsText}
      </Message>
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {possible.map((account) =>
        account.status === "ready" ? (
          <ReadyMember
            key={account.id}
            account={account}
            settings={chosen[account.id]}
            onChange={(settings) => onChoose(account, settings)}
          />
        ) : (
          <UnreadyMember key={account.id} account={account} />
        ),
      )}
    </ul>
  );
}

interface ReadyMemberProps {
  account: Account;
  settings: Settings | undefined;
  onChange(settings: Settings | undefined): void;
}

function ReadyMember({ account, settings, onChange }: ReadyMemberProps) {
  const id = useId();
  const limit = tightest(account);
  const chosen = settings !== undefined;
  return (
    <li className="rounded-xl border bg-card">
      <label htmlFor={id} className="flex min-h-16 items-center gap-3 px-3.5 py-2.5 md:px-4">
        <ProviderMark provider={account.provider} className="size-5" />
        <AccountWords account={account} nameId={`${id}-name`}>
          {account.plan ? <span>{account.plan}</span> : null}
          {limit ? (
            <span className="tabular-nums">
              {text.newChat.limit(limit.label, text.common.percent(percentOf(limit)))}
            </span>
          ) : null}
        </AccountWords>
        <span className="relative flex size-6 shrink-0">
          <input
            id={id}
            type="checkbox"
            aria-labelledby={`${id}-name`}
            checked={chosen}
            onChange={(event) => onChange(event.target.checked ? { mode: "program" } : undefined)}
            className="peer size-6 cursor-pointer appearance-none rounded-full border border-input checked:border-primary checked:bg-primary"
          />
          <Check
            strokeWidth={3}
            className="pointer-events-none absolute inset-1 size-4 text-primary-foreground opacity-0 peer-checked:opacity-100"
          />
        </span>
      </label>
      {settings ? (
        <div className="border-t px-3.5 py-3 md:px-4">
          <MemberSettings
            name={nameOf(account)}
            models={account.models}
            value={settings}
            onChange={onChange}
          />
        </div>
      ) : null}
    </li>
  );
}

function UnreadyMember({ account }: { account: Account }) {
  const overlay = useOverlay();
  return (
    <li className="flex min-h-16 items-center gap-3 rounded-xl border border-dashed px-3.5 py-2.5 md:px-4">
      <ProviderMark provider={account.provider} busy={account.status === "checking"} className="size-5" />
      <AccountWords account={account}>
        <span>{accountStatusNames[account.status]}</span>
      </AccountWords>
      {account.status === "signed_out" ? (
        <Button onClick={() => overlay.open("sign-in", account.id)}>{text.accounts.signIn}</Button>
      ) : null}
      {account.status === "problem" ? <Pill tone="danger">{accountStatusNames.problem}</Pill> : null}
    </li>
  );
}

const nameOf = ({ provider, name }: Account) =>
  [providerNames[provider], accountLabel({ provider, accountName: name })].filter(Boolean).join(" ");

/** The name on one line, and quieter below it what helps to choose. */
function AccountWords({ account, nameId, children }: { account: Account; nameId?: string; children: ReactNode }) {
  const label = accountLabel({ provider: account.provider, accountName: account.name });
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span id={nameId} className="truncate">
        <span className="font-semibold">{providerNames[account.provider]}</span>
        {label ? <span className="text-muted-foreground"> {label}</span> : null}
      </span>
      <span className="flex flex-wrap gap-x-3 text-small text-muted-foreground">{children}</span>
    </span>
  );
}
