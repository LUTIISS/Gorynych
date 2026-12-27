import { Sparkles } from "lucide-react";
import { useState } from "react";
import { problemText } from "@/api/request";
import { Button } from "@/components/ui/button";
import { text } from "@/text";

interface ExplainedProps {
  /** What was said about it already. */
  before?: string;
  ask(): Promise<{ explained: string }>;
}

/** In plain words, by a model of the person, and only when they want it. What it has said stays. */
export function Explained({ before, ask }: ExplainedProps) {
  const words = text.falls;
  const [said, setSaid] = useState(before);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const explain = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      setSaid((await ask()).explained);
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };
  if (said)
    return (
      <section aria-label={words.explained} className="rounded-xl bg-sunken px-4 py-3 text-body whitespace-pre-line">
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
