import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { cancelLogin, sendLoginCode, startLogin } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Account, Login } from "@/api/types";
import { Step } from "@/components/step";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Failed, PageLink, ShowCode, Waiting } from "@/dialogs/sign-in-steps";
import { MOVES, TASKS, TaskSignIn } from "@/dialogs/sign-in-tasks";
import { twinOf } from "@/lib/accounts";
import { useNow } from "@/lib/hooks";
import { signInWarning } from "@/lib/limits";
import { dropLogin, putLogin, useData } from "@/state/data";
import { providerNames, text } from "@/text";

interface SignInDialogProps {
  open: boolean;
  accountId: string | null;
  onClose(): void;
}

export function SignInDialog({ open, accountId, onClose }: SignInDialogProps) {
  const account = useData((data) => data.accounts.find(({ id }) => id === accountId));
  const isForTasks = accountId === TASKS || accountId === MOVES;
  return (
    <Dialog
      open={open && (account !== undefined || isForTasks)}
      onClose={onClose}
      title={isForTasks ? text.signIn.tasks : account ? text.signIn.title(providerNames[account.provider], account.name) : ""}
    >
      {isForTasks ? <TaskSignIn toMove={accountId === MOVES} onClose={onClose} /> : account ? <SignIn account={account} onClose={onClose} /> : null}
    </Dialog>
  );
}

function SignIn({ account, onClose }: { account: Account; onClose(): void }) {
  const found = useData((data) => data.logins.find(({ accountId }) => accountId === account.id));
  // A finished sign-in that has brought the wrong account is put aside, and the next one begins.
  const [passed, setPassed] = useState<string>();
  const again = passed !== undefined;
  const login = found?.id === passed ? undefined : found;
  const now = useNow();
  const [refused, setRefused] = useState<string>();
  const begun = useRef(false);

  const start = useCallback(async () => {
    setRefused(undefined);
    try {
      putLogin(await startLogin(account.id));
    } catch (error) {
      setRefused(problemText(error));
    }
  }, [account.id]);

  // Opening this is already the wish to sign in. A sign-in that is under way goes on, also after a reload.
  const goesOn = login !== undefined && login.step !== "failed" && login.step !== "done";
  const nothingToDo = !again && account.status === "ready" && signInWarning(account, now) === undefined;
  useEffect(() => {
    if (begun.current || goesOn || nothingToDo) return;
    begun.current = true;
    void start();
  }, [goesOn, nothingToDo, start]);

  const cancel = async () => {
    onClose();
    if (!login) return;
    // The dialog is still here while it fades away, and must not take the empty place for a wish to begin.
    begun.current = true;
    dropLogin(login.id);
    // Nothing to tell when it fails: the sign-in runs out by itself in a few minutes.
    await cancelLogin(login.id).catch(() => {});
  };

  if (refused !== undefined) return <Failed problem={refused} onRetry={start} />;
  if (login?.step === "failed") return <Failed problem={login.problem} onRetry={start} />;
  if (login?.step === "done" || (!login && nothingToDo)) {
    const withOther = () => {
      setPassed(login?.id ?? "");
      void start();
    };
    return <Done account={account} onOther={withOther} onClose={onClose} />;
  }
  return (
    <div className="flex flex-col gap-5">
      {/* From the first moment, so that it is read while the Mac prepares the link */}
      <p className="text-soft-foreground">{text.signIn.whose}</p>
      {!login || login.step === "starting" || !login.url ? <Waiting>{text.signIn.starting}</Waiting> : null}
      {login?.url && login.step === "open_link" ? <OpenLink key={login.id} login={login} url={login.url} /> : null}
      {login?.url && login.step === "show_code" ? <ShowCode login={login} url={login.url} /> : null}
      <Button variant="ghost" className="-ms-4 self-start" onClick={cancel}>
        {text.signIn.cancel}
      </Button>
    </div>
  );
}

function OpenLink({ login, url }: { login: Login; url: string }) {
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string>();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim() || checking) return;
    setChecking(true);
    setProblem(undefined);
    try {
      putLogin(await sendLoginCode(login.id, code.trim()));
      // Stays in this state until the stream tells how it went.
    } catch (error) {
      setProblem(problemText(error));
      setChecking(false);
    }
  };

  return (
    <ol className="flex flex-col gap-5">
      <Step number={1} title={text.signIn.openStep}>
        <PageLink url={url} />
      </Step>
      <Step number={2} title={login.wantsCode ? text.signIn.codeStep : text.signIn.finishStep}>
        {login.wantsCode ? (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <Field
              label={text.signIn.code}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              problem={problem}
              disabled={checking}
              autoComplete="one-time-code"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
            />
            {checking ? (
              <Waiting>{text.signIn.checkingCode}</Waiting>
            ) : (
              <Button type="submit" variant="primary" className="self-start" disabled={!code.trim()}>
                {text.signIn.confirm}
              </Button>
            )}
          </form>
        ) : (
          <Waiting>{text.signIn.waiting}</Waiting>
        )}
      </Step>
    </ol>
  );
}

interface DoneProps {
  account: Account;
  onOther(): void;
  onClose(): void;
}

/** Which account has come out of it. Easy to get wrong: the browser signs in with the account it remembers. */
function Done({ account, onOther, onClose }: DoneProps) {
  const twin = useData((data) => twinOf(account, data.accounts));
  return (
    <div role="status" className="flex flex-col items-start gap-4">
      <div className="flex flex-col gap-1">
        <p className="font-medium">{text.signIn.done}</p>
        {account.email ? <p className="text-soft-foreground wrap-anywhere">{text.signIn.doneAs(account.email)}</p> : null}
        {twin ? null : (
          <p className="text-soft-foreground">
            {text.signIn.doneText(`${providerNames[account.provider]} ${account.name}`)}
          </p>
        )}
      </div>
      {twin ? (
        <>
          <p className="rounded-lg bg-warning-tint px-3 py-2 text-small text-warning">{text.signIn.twin(twin.name)}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={onOther}>
              {text.signIn.other}
            </Button>
            <Button variant="ghost" onClick={onClose}>
              {text.signIn.keep}
            </Button>
          </div>
        </>
      ) : (
        <Button variant="primary" onClick={onClose}>
          {text.common.ready}
        </Button>
      )}
    </div>
  );
}
