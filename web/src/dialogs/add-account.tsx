import { type FormEvent, useId, useState } from "react";
import { addAccount } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Account, Provider } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { data, putAccount, useData } from "@/state/data";
import { accountStatusNames, providerNames, text } from "@/text";

interface AddAccountDialogProps {
  open: boolean;
  /** Without it the program is chosen here. */
  provider: Provider | undefined;
  onClose(): void;
  /** The account is there, signed out. The next step is to sign in. */
  onAdded(accountId: string): void;
}

export function AddAccountDialog({ open, provider, onClose, onAdded }: AddAccountDialogProps) {
  const title = provider ? text.accounts.addTo(providerNames[provider]) : text.accounts.addAny;
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <AddAccount provider={provider} onAdded={onAdded} />
    </Dialog>
  );
}

const providers = Object.keys(providerNames) as Provider[];

/** Why a program cannot take one more account. Nothing when it can. */
function hindrance(provider: Provider, accounts: Account[]): string | undefined {
  if (provider === "antigravity") return text.accounts.onlyOne;
  const installed = accounts.some((account) => account.provider === provider && account.status !== "not_installed");
  return installed ? undefined : accountStatusNames.not_installed;
}

function AddAccount({ provider: given, onAdded }: Pick<AddAccountDialogProps, "provider" | "onAdded">) {
  const accounts = useData((state) => state.accounts);
  const [wanted, setWanted] = useState(given);
  const chosen = wanted ?? providers.find((one) => !hindrance(one, accounts));
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const ready = chosen !== undefined && name.trim() !== "";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const called = name.trim();
    if (!chosen || !called || busy) return;
    const taken = data
      .get()
      .accounts.some((other) => other.provider === chosen && other.name.toLowerCase() === called.toLowerCase());
    if (taken) {
      setProblem(text.accounts.nameTaken);
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      const account = await addAccount(chosen, called);
      putAccount(account);
      onAdded(account.id);
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {given ? null : (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-small font-medium text-soft-foreground">{text.accounts.which}</legend>
          {providers.map((provider) => (
            <ProviderOption
              key={provider}
              provider={provider}
              checked={provider === chosen}
              hindrance={hindrance(provider, accounts)}
              onChoose={() => {
                setWanted(provider);
                setProblem(undefined);
              }}
            />
          ))}
        </fieldset>
      )}
      <Field
        label={text.accounts.nameLabel}
        hint={text.accounts.nameHint}
        problem={problem}
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={40}
        autoComplete="off"
        enterKeyHint="done"
        autoFocus={given !== undefined}
      />
      <Button type="submit" variant="primary" className="self-start" disabled={busy || !ready}>
        {text.accounts.addAndSignIn}
      </Button>
    </form>
  );
}

interface ProviderOptionProps {
  provider: Provider;
  checked: boolean;
  hindrance: string | undefined;
  onChoose(): void;
}

function ProviderOption({ provider, checked, hindrance, onChoose }: ProviderOptionProps) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex min-h-12 items-center gap-3 rounded-lg border px-3.5 transition-colors duration-150",
        "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
        hindrance ? "border-dashed" : "bg-background",
        checked && "border-primary",
      )}
    >
      <ProviderMark provider={provider} className="size-5" />
      <span className="flex min-w-0 flex-1 flex-col py-1.5">
        <span id={`${id}-name`} className={cn("font-medium", hindrance && "text-soft-foreground")}>
          {providerNames[provider]}
        </span>
        {hindrance ? (
          <span id={`${id}-why`} className="text-small text-muted-foreground">
            {hindrance}
          </span>
        ) : null}
      </span>
      <input
        id={id}
        type="radio"
        name="provider"
        aria-labelledby={`${id}-name`}
        aria-describedby={hindrance ? `${id}-why` : undefined}
        checked={checked}
        disabled={hindrance !== undefined}
        onChange={onChoose}
        className="size-5 shrink-0 appearance-none rounded-full border border-input outline-none checked:border-6 checked:border-primary disabled:opacity-0"
      />
    </label>
  );
}
