import { useLayoutEffect, useRef, useState } from "react";
import { problemText } from "@/api/request";
import { Dialog } from "@/components/ui/dialog";
import { useWhileSeen } from "@/lib/hooks";
import { text } from "@/text";

interface LogProps {
  open: boolean;
  onClose(): void;
  name: string;
  /** What it has written until now. */
  read(): Promise<{ said: string }>;
}

/** What a server or a container has written. It goes on while somebody reads. */
export function Log({ open, onClose, name, read }: LogProps) {
  return (
    <Dialog open={open} onClose={onClose} title={text.servers.logOf(name)} roomy>
      <Said read={read} />
    </Dialog>
  );
}

const EVERY = 2000;
/** So near to the end, in pixels, somebody reads the end. */
const AT_END = 24;

function Said({ read }: Pick<LogProps, "read">) {
  const [said, setSaid] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const box = useRef<HTMLPreElement>(null);
  const isAtEnd = useRef(true);
  const asking = useRef(false);

  useWhileSeen(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      const { said } = await read();
      setSaid(said.trimEnd());
      setProblem(undefined);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      asking.current = false;
    }
  }, EVERY);

  // Whoever reads further up is left there.
  useLayoutEffect(() => {
    if (isAtEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [said]);

  if (said === undefined && problem) {
    return (
      <p role="alert" className="pb-2 text-danger">
        {problem}
      </p>
    );
  }
  return (
    <pre
      ref={box}
      tabIndex={0}
      aria-busy={said === undefined}
      onScroll={({ currentTarget: { scrollTop, clientHeight, scrollHeight } }) => {
        isAtEnd.current = scrollTop + clientHeight > scrollHeight - AT_END;
      }}
      className="scroller quiet-scrollbar mb-1 max-h-[60vh] min-h-32 rounded-lg bg-sunken p-3 font-mono text-small whitespace-pre-wrap wrap-anywhere"
    >
      {said === "" ? <span className="text-muted-foreground">{text.servers.logEmpty}</span> : said}
    </pre>
  );
}
