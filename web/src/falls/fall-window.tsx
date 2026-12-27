import { ChevronRight, Sparkles } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { explainFall, haveSeenFalls, readFalls, readReport } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Fall } from "@/api/types";
import { ChatLink } from "@/components/chat-link";
import { CopyButton } from "@/components/copy-button";
import { Failure } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { TickLine } from "@/components/ui/tick";
import { copyText, copyWhenKnown } from "@/lib/clipboard";
import { useNow } from "@/lib/hooks";
import { moment } from "@/lib/time";
import { useData } from "@/state/data";
import { Output } from "@/thread/code-block";
import { text } from "@/text";
import { issueAbout } from "./issue";

interface FallDialogProps {
  open: boolean;
  /** Its name, which is the moment at which it was. */
  at: string | null;
  onClose(): void;
}

/** What has happened in plain words, what is not lost, and everything for whoever repairs it with one press. */
export function FallDialog({ open, at, onClose }: FallDialogProps) {
  const now = useNow();
  const [falls, setFalls] = useState<Fall[]>();
  const [problem, setProblem] = useState<string>();
  const [whole, setWhole] = useState(true);
  const ask = () => {
    setProblem(undefined);
    readFalls().then(({ falls }) => setFalls(falls), (error) => setProblem(problemText(error)));
  };
  useEffect(() => {
    if (!open) return;
    ask();
    // Whoever has opened it knows of it. If that is not kept, the line only stays.
    haveSeenFalls().catch(() => {});
  }, [open]);

  const words = text.falls;
  const fall = falls?.find((one) => one.at === at) ?? falls?.at(-1);
  const report = async () => (await readReport(fall?.at, whole && fall?.hand !== undefined)).report;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={words.title}
      description={fall ? words.when(moment(fall.at, now), fall.version, fall.times) : undefined}
      footer={
        fall ? (
          <>
            {fall.hand ? <TickLine on={whole} label={words.whole} onChange={setWhole} /> : null}
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <CopyButton variant="primary" value={() => copyWhenKnown(report())} label={words.copy} worded />
              <Button asChild variant="ghost">
                <a href={issueAbout(fall)} target="_blank" rel="noreferrer" onClick={() => void readReport(fall.at).then(({ report }) => copyText(report))}>
                  {words.github}
                </a>
              </Button>
            </div>
            <p className="mt-1.5 text-small text-muted-foreground">{words.githubHint}</p>
          </>
        ) : undefined
      }
    >
      {problem ? <Failure title={words.failed} problem={problem} onRetry={ask} /> : null}
      {fall ? (
        <div className="flex flex-col gap-4">
          <p>{words.kinds[fall.kind]}</p>
          {fall.hand ? <InHand hand={fall.hand} /> : null}
          <p className="text-soft-foreground">{words.kept}</p>
          <Explained key={fall.at} fall={fall} />
          {fall.trace ? (
            <Unfolds label={words.report}>
              <Output label={words.report}>{fall.trace}</Output>
            </Unfolds>
          ) : null}
        </div>
      ) : problem ? null : (
        <p role="status" className="text-muted-foreground">
          {falls ? words.nothing : words.loading}
        </p>
      )}
    </Dialog>
  );
}

function InHand({ hand: { words: command, chatId } }: { hand: NonNullable<Fall["hand"]> }) {
  const words = text.falls;
  const title = useData((data) => data.chats.find(({ id, deletedAt }) => id === chatId && !deletedAt)?.title);
  return (
    <div className="flex flex-col gap-1.5">
      <p>
        {chatId && title ? (
          <>
            {words.inHandOf}{" "}
            <ChatLink chatId={chatId} className="underline decoration-current/45 underline-offset-4">
              {title}
            </ChatLink>
          </>
        ) : (
          words.inHand
        )}
      </p>
      <Output label={words.command}>{command}</Output>
      <p className="text-soft-foreground">{words.noMore}</p>
    </div>
  );
}

/** By a model of the person, and only when they want it. What it has said once stays. */
function Explained({ fall }: { fall: Fall }) {
  const words = text.falls;
  const [said, setSaid] = useState(fall.explained);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const explain = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      setSaid((await explainFall(fall.at)).explained);
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };
  if (said)
    return (
      <section aria-label={words.explained} className="rounded-xl bg-sunken px-4 py-3 whitespace-pre-line">
        {said}
      </section>
    );
  return (
    <div className="flex flex-col items-start gap-1.5">
      <Button disabled={busy} onClick={() => void explain()}>
        <Sparkles />
        {busy ? words.explaining : words.explain}
      </Button>
      <p role="status" className={problem ? "text-small text-danger" : "text-small text-muted-foreground"}>
        {problem ?? words.explainHint}
      </p>
    </div>
  );
}

function Unfolds({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-control items-center gap-1.5 self-start rounded-md text-small text-soft-foreground hover:text-foreground"
      >
        <ChevronRight className={open ? "size-4 rotate-90" : "size-4"} />
        {label}
      </button>
      {open ? children : null}
    </div>
  );
}
