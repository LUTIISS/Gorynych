import { useCallback, useEffect, useRef, useState } from "react";
import { cancelLogin, startTaskLogin } from "@/api/calls";
import { problemText } from "@/api/request";
import { Button } from "@/components/ui/button";
import { Failed, ShowCode, Waiting } from "@/dialogs/sign-in-steps";
import { askAboutMine } from "@/project/shelf";
import { dropLogin, putLogin, useData } from "@/state/data";
import { text } from "@/text";

/** The sign-in of the program that the tasks come through. It belongs to no subscription (crates/core/src/login.rs). */
export const TASKS = "tasks";
/** The same, for the right to put cards into other columns. */
export const MOVES = "moves";

export function TaskSignIn({ toMove, onClose }: { toMove: boolean; onClose(): void }) {
  const login = useData((data) => data.logins.find(({ accountId }) => accountId === TASKS));
  const [refused, setRefused] = useState<string>();
  const begun = useRef(false);
  const isDone = login?.step === "done";

  const start = useCallback(async () => {
    setRefused(undefined);
    try {
      putLogin(await startTaskLogin(toMove));
    } catch (error) {
      setRefused(problemText(error));
    }
  }, [toMove]);

  // Opening this is already the wish to sign in. A sign-in that is under way goes on, also after a reload.
  const goesOn = login !== undefined && login.step !== "failed" && login.step !== "done";
  useEffect(() => {
    if (begun.current || goesOn) return;
    begun.current = true;
    void start();
  }, [goesOn, start]);
  useEffect(() => {
    if (isDone) void askAboutMine();
  }, [isDone]);
  // Whoever opens this again wants another one.
  const over = isDone ? login.id : undefined;
  useEffect(() => () => void (over && dropLogin(over)), [over]);

  const cancel = async () => {
    onClose();
    if (!login) return;
    begun.current = true;
    dropLogin(login.id);
    // Nothing to tell when it fails: the sign-in runs out by itself in a few minutes.
    await cancelLogin(login.id).catch(() => {});
  };

  if (refused !== undefined) return <Failed problem={refused} onRetry={start} />;
  if (login?.step === "failed") return <Failed problem={login.problem} onRetry={start} />;
  if (isDone) {
    return (
      <div role="status" className="flex flex-col items-start gap-4">
        <div className="flex flex-col gap-1">
          <p className="font-medium">{text.signIn.done}</p>
          <p className="text-soft-foreground">{toMove ? text.signIn.movesDone : text.signIn.tasksDone}</p>
        </div>
        <Button variant="primary" onClick={onClose}>
          {text.common.ready}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <p className="text-soft-foreground">{toMove ? text.signIn.movesText : text.signIn.tasksText}</p>
      {login?.url && login.step === "show_code" ? (
        <ShowCode login={login} url={login.url} />
      ) : (
        <Waiting>{text.signIn.starting}</Waiting>
      )}
      <Button variant="ghost" className="-ms-4 self-start" onClick={cancel}>
        {text.signIn.cancel}
      </Button>
    </div>
  );
}
