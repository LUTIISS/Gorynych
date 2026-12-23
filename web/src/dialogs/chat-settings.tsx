import { Archive, ArchiveRestore, Plus } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { addMember, changeChat, changeMember, removeMember } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Account, Chat, Member } from "@/api/types";
import { MemberSettings } from "@/components/member-settings";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import type { Settings } from "@/lib/chats";
import { accountLabel } from "@/lib/names";
import { SectionLabel } from "@/shell/chat-list";
import { putChat, useData } from "@/state/data";
import { providerNames, text } from "@/text";

interface ChatSettingsDialogProps {
  open: boolean;
  chatId: string | undefined;
  onClose(): void;
}

export function ChatSettingsDialog({ open, chatId, onClose }: ChatSettingsDialogProps) {
  const chat = useData((data) => data.chats.find(({ id }) => id === chatId));
  return (
    <Dialog open={open && chat !== undefined} onClose={onClose} title={text.settings.title} roomy>
      {chat ? <ChatSettings chat={chat} /> : null}
    </Dialog>
  );
}

function ChatSettings({ chat }: { chat: Chat }) {
  const accounts = useData((data) => data.accounts);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const others = accounts.filter(
    ({ id, status }) => status === "ready" && !chat.members.some(({ accountId }) => accountId === id),
  );

  /** What has changed comes through the stream. A member in an answer has no `rev`, so it cannot be told from an old one. */
  const attempt = async (act: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setProblem(undefined);
    try {
      await act();
      return true;
    } catch (error) {
      setProblem(problemText(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {problem ? (
        <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {problem}
        </p>
      ) : null}
      <Rename key={chat.title} chat={chat} busy={busy} onRename={(title) => attempt(async () => putChat(await changeChat(chat.id, { title })))} />
      <section className="-mx-2.5">
        <SectionLabel>{text.settings.members}</SectionLabel>
        <ul className="flex flex-col gap-2 px-2.5">
          {chat.members.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              account={accounts.find(({ id }) => id === member.accountId)}
              // An empty model is the program's own choice.
              onChange={({ mode, model = "" }) => attempt(() => changeMember(member.id, { mode, model }))}
            />
          ))}
        </ul>
        <p className="mt-2 px-2.5 text-small text-muted-foreground">{text.settings.fromNext}</p>
      </section>
      {others.length > 0 ? (
        <section className="-mx-2.5">
          <SectionLabel>{text.settings.add}</SectionLabel>
          <div className="flex flex-wrap gap-2 px-2.5">
            {others.map((account) => (
              <Button
                key={account.id}
                disabled={busy}
                onClick={() => attempt(() => addMember(chat.id, { accountId: account.id, mode: "program" }))}
              >
                <Plus />
                {providerNames[account.provider]} {accountLabel({ provider: account.provider, accountName: account.name })}
              </Button>
            ))}
          </div>
        </section>
      ) : null}
      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <p className="min-w-0 flex-1 basis-popup text-small text-muted-foreground">{text.settings.archiveText}</p>
        <Button
          disabled={busy}
          onClick={() => attempt(async () => putChat(await changeChat(chat.id, { archived: !chat.archived })))}
        >
          {chat.archived ? <ArchiveRestore /> : <Archive />}
          {chat.archived ? text.settings.unarchive : text.settings.archive}
        </Button>
      </div>
    </div>
  );
}

function Rename({ chat, busy, onRename }: { chat: Chat; busy: boolean; onRename(title: string): void }) {
  const [title, setTitle] = useState(chat.title);
  const changed = title.trim() !== "" && title.trim() !== chat.title;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (changed) onRename(title.trim());
  };
  return (
    <form onSubmit={submit} className="flex items-end gap-2">
      <Field
        label={text.settings.name}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        autoComplete="off"
        enterKeyHint="done"
        className="flex-1"
      />
      {changed ? (
        <Button type="submit" variant="primary" disabled={busy}>
          {text.common.save}
        </Button>
      ) : null}
    </form>
  );
}

interface MemberRowProps {
  member: Member;
  account: Account | undefined;
  /** Resolves to whether it has been accepted. */
  onChange(settings: Settings): Promise<boolean>;
}

function MemberRow({ member, account, onChange }: MemberRowProps) {
  const [leaving, setLeaving] = useState(false);
  // Shown until the stream brings the same, so the choice does not jump back for a moment.
  const [chosen, setChosen] = useState<Settings>();
  const { model, mode } = member;
  useEffect(() => setChosen(undefined), [model, mode]);
  const choose = async (settings: Settings) => {
    setChosen(settings);
    if (!(await onChange(settings))) setChosen(undefined);
  };
  const label = accountLabel(member);
  const name = [providerNames[member.provider], label].filter(Boolean).join(" ");
  return (
    <li className="flex flex-col gap-3 rounded-xl border p-3">
      <div className="flex items-center gap-2.5">
        <ProviderMark provider={member.provider} />
        <span className="min-w-0 flex-1 truncate">
          <span className="font-semibold">{providerNames[member.provider]}</span>
          {label ? <span className="text-muted-foreground"> {label}</span> : null}
        </span>
        <Button
          variant="ghost"
          size="compact"
          className="-me-3"
          onClick={() => setLeaving(true)}
          aria-label={text.settings.removeLabel(name)}
        >
          {text.settings.remove}
        </Button>
      </div>
      <MemberSettings name={name} models={account?.models ?? []} value={chosen ?? member} onChange={choose} />
      <Confirm
        open={leaving}
        onClose={() => setLeaving(false)}
        title={text.settings.removeTitle(name)}
        text={text.settings.removeText}
        action={text.settings.remove}
        onConfirm={() => removeMember(member.id)}
      />
    </li>
  );
}
