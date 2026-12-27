import { Archive, ArchiveRestore, Plus, TextSearch, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { addMember, changeChat, changeMember, removeMember } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Account, Chat, Check, Member } from "@/api/types";
import { BoundsOfChat } from "@/bounds/bounds-of-chat";
import { MemberSettings } from "@/components/member-settings";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ContextOfChat } from "@/context/context-of-chat";
import type { Settings } from "@/lib/chats";
import { showCombo } from "@/lib/keys";
import { commonMode } from "@/lib/modes";
import { accountLabel, shortName } from "@/lib/names";
import { useOverlay } from "@/lib/overlay";
import { SectionLabel } from "@/shell/chat-list";
import { archive, remove, rename } from "@/state/chat-actions";
import { putChat, useData } from "@/state/data";
import { chooseMinds, useMindOf } from "@/state/minds";
import { chooseMode, useModeOf } from "@/state/modes";
import { readMode } from "@/state/new-chat";
import { useSetting } from "@/state/settings";
import { doIt, useKeysOf } from "@/state/shortcuts";
import { CheckChoice, ChecksOthers, USUAL_ROUNDS } from "@/together/check-choice";
import { CHECKER } from "@/together/roles";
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
  const { leave } = useOverlay();
  const accounts = useData((data) => data.accounts);
  const project = useData((data) => data.projects.find(({ id }) => id === chat.projectId));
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

  // Whoever joins does as the others do, like in a new chat. Where they differ it is the usual one.
  const modeOf = useModeOf();
  const usual = useSetting("mode", readMode);
  const modeToJoin = commonMode(chat.members.map(modeOf)) ?? usual;

  const [check, setCheck] = useCheck(chat, attempt);
  const canCheck = chat.members.length > 1;

  // What follows is told in a notice with a way back, and it would lie under this dialog. It also leads to another page, and not before the
  // dialog is out of the history: a phone may take longer for that step back than the Mac for its answer.
  const leaveAnd = (act: () => Promise<void>) => () => leave(() => void act());

  return (
    <div className="flex flex-col gap-6">
      {problem ? (
        <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        <Rename chat={chat} />
        <FindHere />
      </div>
      <section className="-mx-2.5">
        <SectionLabel>{text.settings.members}</SectionLabel>
        <ul className="flex flex-col gap-2 px-2.5">
          {chat.members.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              account={accounts.find(({ id }) => id === member.accountId)}
              onChange={(change) => attempt(() => changeMember(member.id, change))}
            >
              {canCheck && member.role === CHECKER ? (
                <ChecksOthers
                  on={check?.by === member.id}
                  onChange={(on) => setCheck(on ? { by: member.id, rounds: check?.rounds ?? USUAL_ROUNDS } : undefined)}
                />
              ) : null}
            </MemberRow>
          ))}
        </ul>
        <p className="mt-2 px-2.5 text-small text-muted-foreground">{text.settings.fromNext}</p>
      </section>
      {canCheck ? (
        <section className="-mx-2.5">
          <SectionLabel>{text.check.title}</SectionLabel>
          <div className="px-2.5">
            <CheckChoice
              people={chat.members.map((member) => ({ id: member.id, name: shortName(member, chat.members) }))}
              value={check}
              onChange={setCheck}
            />
          </div>
        </section>
      ) : null}
      <section className="-mx-2.5">
        <SectionLabel>{text.bounds.title}</SectionLabel>
        <div className="px-2.5">
          <BoundsOfChat chat={chat} />
        </div>
      </section>
      {others.length > 0 ? (
        <section className="-mx-2.5">
          <SectionLabel>{text.settings.add}</SectionLabel>
          <div className="flex flex-wrap gap-2 px-2.5">
            {others.map((account) => (
              <Button
                key={account.id}
                disabled={busy}
                onClick={() => attempt(() => addMember(chat.id, { accountId: account.id, mode: modeToJoin }))}
              >
                <Plus />
                {providerNames[account.provider]} {accountLabel({ provider: account.provider, accountName: account.name })}
              </Button>
            ))}
          </div>
        </section>
      ) : null}
      {project ? (
        <section className="-mx-2.5">
          <SectionLabel>{text.context.title}</SectionLabel>
          <div className="px-2.5">
            <ContextOfChat project={project} />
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

/** Shown as chosen until the stream brings the same, or the Mac says no. */
function useCheck(chat: Chat, attempt: (act: () => Promise<unknown>) => Promise<boolean>) {
  const [asked, setAsked] = useState<{ check: Check | undefined }>();
  const known = `${chat.check?.by} ${chat.check?.rounds}`;
  useEffect(() => setAsked(undefined), [known]);
  const set = async (check: Check | undefined) => {
    setAsked({ check });
    const done = await attempt(async () => putChat(await changeChat(chat.id, { check: check ?? null })));
    if (!done) setAsked(undefined);
  };
  return [asked ? asked.check : chat.check, set] as const;
}

/** A phone has no keys for it, and whoever works with the mouse does not know them. */
function FindHere() {
  const overlay = useOverlay();
  const keysOf = useKeysOf();
  return (
    <Button variant="ghost" onClick={() => overlay.leave(() => doIt("find"))} className="-mx-2.5 justify-start gap-2.5 px-2.5 font-normal">
      <TextSearch className="text-muted-foreground" />
      {text.find.title}
      <kbd aria-hidden="true" className="ms-auto font-sans text-label font-normal text-muted-foreground pointer-coarse:hidden">
        {showCombo(keysOf("find"))}
      </kbd>
    </Button>
  );
}

/** The name is kept as in the Finder: with Enter, on leaving the field, and when the dialog closes over it. */
function Rename({ chat }: { chat: Chat }) {
  /** Nothing until something is typed, so that a name from another device is seen. */
  const [typed, setTyped] = useState<string>();
  /** On its way to the Mac. */
  const going = useRef<string>(undefined);
  const keep = async () => {
    const title = typed?.trim();
    if (!title || title === chat.title) return setTyped(undefined);
    if (title === going.current) return;
    going.current = title;
    const isKept = await rename(chat, title);
    going.current = undefined;
    if (isKept) setTyped((now) => (now?.trim() === title ? undefined : now));
  };
  const latest = useRef(keep);
  useLayoutEffect(() => {
    latest.current = keep;
  });
  // A field that goes away with the dialog tells nobody that it has lost the focus.
  useEffect(() => () => void latest.current(), []);
  return (
    <Field
      label={text.settings.name}
      value={typed ?? chat.title}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={() => void keep()}
      onKeyDown={({ key, nativeEvent, currentTarget }) => {
        if (nativeEvent.isComposing) return;
        if (key === "Enter") currentTarget.blur();
        if (key === "Escape") setTyped(undefined);
      }}
      data-line={typed === undefined ? undefined : ""}
      // What stands in it otherwise is on the Mac, and keeps nobody from loading the page anew.
      data-kept={typed === undefined ? "" : undefined}
      autoComplete="off"
      enterKeyHint="done"
    />
  );
}

interface MemberRowProps {
  member: Member;
  account: Account | undefined;
  /** Resolves to whether it has been accepted. An empty one is no part at all. */
  onChange(change: { role: string }): Promise<boolean>;
  children?: ReactNode;
}

function MemberRow({ member, account, onChange, children }: MemberRowProps) {
  const [leaving, setLeaving] = useState(false);
  const mode = useModeOf()(member);
  const mind = useMindOf()(member);
  // Shown until the stream brings the same, so the choice does not jump back for a moment.
  const [chosen, setChosen] = useState<Pick<Settings, "role">>();
  const { role } = chosen ?? member;
  useEffect(() => setChosen(undefined), [member.role]);
  // What a role did to the mode, and whether the person has chosen it by hand. While this dialog is open.
  const [memory, setMemory] = useState<Pick<Settings, "before" | "byHand">>({});
  const choose = async ({ before, byHand, ...next }: Settings) => {
    setMemory({ before, byHand });
    if (next.mode !== mode) chooseMode([member.id], next.mode);
    if (next.model !== mind.model || next.effort !== mind.effort) chooseMinds({ [member.id]: { model: next.model, effort: next.effort } });
    if (next.role === role) return;
    setChosen({ role: next.role });
    if (!(await onChange({ role: next.role ?? "" }))) setChosen(undefined);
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
      <MemberSettings
        name={name}
        provider={member.provider}
        account={account}
        keeps={member.keeps}
        value={{ ...mind, role, mode, ...memory }}
        onChange={choose}
      />
      {children}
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
