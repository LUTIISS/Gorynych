import { Archive, ArchiveRestore, Plus, Trash2 } from "lucide-react";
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
import { archive, remove } from "@/state/chat-actions";
import { putChat, useData } from "@/state/data";
import { chooseMode, useModeOf } from "@/state/modes";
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
      {chat ? <ChatSettings chat={chat} onClose={onClose} /> : null}
    </Dialog>
  );
}

function ChatSettings({ chat, onClose }: { chat: Chat; onClose(): void }) {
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

  // What follows is told in a notice with a way back, and it would lie under this dialog.
  const leaveAnd = (act: () => Promise<void>) => () => {
    onClose();
    void act();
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
              onModel={(model = "") => attempt(() => changeMember(member.id, { model }))}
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
      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button onClick={leaveAnd(() => archive(chat, !chat.archived))}>
          {chat.archived ? <ArchiveRestore /> : <Archive />}
          {chat.archived ? text.actions.unarchive : text.actions.archive}
        </Button>
        <Button variant="ghost" className="text-danger" onClick={leaveAnd(() => remove(chat))}>
          <Trash2 />
          {text.actions.remove}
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
  onModel(model: string | undefined): Promise<boolean>;
}

function MemberRow({ member, account, onModel }: MemberRowProps) {
  const [leaving, setLeaving] = useState(false);
  const mode = useModeOf()(member);
  // Shown until the stream brings the same, so the choice does not jump back for a moment.
  const [chosen, setChosen] = useState<Pick<Settings, "model">>();
  const { model } = chosen ?? member;
  useEffect(() => setChosen(undefined), [member.model]);
  const choose = async (settings: Settings) => {
    if (settings.mode !== mode) chooseMode([member.id], settings.mode);
    if (settings.model === model) return;
    setChosen({ model: settings.model });
    if (!(await onModel(settings.model))) setChosen(undefined);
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
      <MemberSettings name={name} models={account?.models ?? []} value={{ model, mode }} onChange={choose} />
      {member.later ? <p className="text-small text-muted-foreground">{text.mode.laterOne}</p> : null}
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
