import { Laptop, MoonStar, PencilLine, TriangleAlert, Unplug } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { addMac, forgetMac, renameMac } from "@/api/calls";
import { problemText } from "@/api/request";
import type { OtherMac } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { MoreButton } from "@/components/ui/menu";
import { useNow } from "@/lib/hooks";
import { howWords } from "@/macs/words";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

const words = text.macs;

/** The other Macs of the person, and a field for the link of one more. */
export function MacsSettings() {
  const macs = useData((data) => data.macs);
  const title = useId();
  return (
    <section aria-labelledby={title} className="flex flex-col gap-3">
      <div>
        <h2 id={title} className="font-semibold">
          {words.title}
        </h2>
        <p className="mt-0.5 text-small text-pretty text-muted-foreground">{words.lead}</p>
      </div>
      {macs.length > 0 ? (
        <ul aria-label={words.title} className="divide-y rounded-xl border bg-card">
          {macs.map((mac) => (
            <Row key={mac.id} mac={mac} />
          ))}
        </ul>
      ) : null}
      <Add />
    </section>
  );
}

function Row({ mac }: { mac: OtherMac }) {
  const now = useNow();
  const [asks, setAsks] = useState<"rename" | "forget">();
  const chats = useData((data) => data.chats.filter(({ id }) => id.startsWith(`~${mac.id}~`)).length);
  const Icon = mac.state === "here" ? Laptop : mac.state === "strange" ? Unplug : mac.opened ? TriangleAlert : MoonStar;
  return (
    <li className="flex min-h-14 items-center gap-3 py-2 ps-4 pe-2">
      <Icon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{mac.name}</p>
        <p className="text-small text-muted-foreground wrap-anywhere">
          {mac.opened ? words.openedText(mac.address) : howWords(mac, now)}
          {chats > 0 && !mac.opened ? `, ${words.chats(chats)}` : null}
        </p>
      </div>
      <MoreButton
        label={words.about(mac.name)}
        groups={[
          [{ label: words.rename, icon: PencilLine, run: () => setAsks("rename") }],
          [{ label: words.remove, icon: Unplug, run: () => setAsks("forget"), danger: true }],
        ]}
      />
      <RenameDialog mac={mac} open={asks === "rename"} onClose={() => setAsks(undefined)} />
      <Confirm
        open={asks === "forget"}
        onClose={() => setAsks(undefined)}
        title={words.removeAsk(mac.name)}
        text={words.removeText(mac.name)}
        action={words.remove}
        onConfirm={() => forgetMac(mac.id)}
      />
    </li>
  );
}

function Add() {
  const [link, setLink] = useState("");
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy || !link.trim()) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const mac = await addMac(link.trim());
      setLink("");
      showNotice(words.added(mac.name));
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };
  return (
    <form onSubmit={add} className="flex flex-col gap-2">
      <Field
        label={words.field}
        value={link}
        onChange={({ target }) => {
          setLink(target.value);
          setProblem(undefined);
        }}
        placeholder={words.placeholder}
        hint={words.how}
        problem={problem}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        inputMode="url"
      />
      {/* The main button of this page is the one for a phone */}
      <Button type="submit" disabled={isBusy || !link.trim()} className="self-start max-sm:w-full">
        {isBusy ? words.adding : words.add}
      </Button>
    </form>
  );
}

function RenameDialog({ mac, open, onClose }: { mac: OtherMac; open: boolean; onClose(): void }) {
  const [name, setName] = useState(mac.name);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    onClose();
    try {
      await renameMac(mac.id, name.trim());
    } catch (error) {
      showNotice(problemText(error));
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title={words.rename}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <Field label={words.name} value={name} onChange={({ target }) => setName(target.value)} maxLength={60} autoFocus />
        <Button type="submit" variant="primary" disabled={!name.trim()} className="self-start max-sm:w-full">
          {text.common.save}
        </Button>
      </form>
    </Dialog>
  );
}
