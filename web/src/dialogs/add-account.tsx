import { type FormEvent, useState } from "react";
import { addAccount } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Provider } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { data, putAccount } from "@/state/data";
import { providerNames, text } from "@/text";

interface AddAccountDialogProps {
  open: boolean;
  provider: Provider;
  onClose(): void;
  /** The account is there, signed out. The next step is to sign in. */
  onAdded(accountId: string): void;
}

export function AddAccountDialog({ open, provider, onClose, onAdded }: AddAccountDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title={text.accounts.addTo(providerNames[provider])}>
      <AddAccount provider={provider} onAdded={onAdded} />
    </Dialog>
  );
}

function AddAccount({ provider, onAdded }: { provider: Provider; onAdded(accountId: string): void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const wanted = name.trim();
    if (!wanted || busy) return;
    const taken = data
      .get()
      .accounts.some((other) => other.provider === provider && other.name.toLowerCase() === wanted.toLowerCase());
    if (taken) {
      setProblem(text.accounts.nameTaken);
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      const account = await addAccount(provider, wanted);
      putAccount(account);
      onAdded(account.id);
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field
        label={text.accounts.nameLabel}
        hint={text.accounts.nameHint}
        problem={problem}
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={40}
        autoComplete="off"
        enterKeyHint="done"
        autoFocus
      />
      <Button type="submit" variant="primary" className="self-start" disabled={busy || !name.trim()}>
        {text.accounts.addAndSignIn}
      </Button>
    </form>
  );
}
