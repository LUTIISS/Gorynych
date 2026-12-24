import type { ReactNode } from "react";
import type { Why } from "@/api/types";
import { Message } from "@/components/states";
import { text } from "@/text";

interface NotShownProps {
  why: Why | "no_connection";
  action?: ReactNode;
}

/** Why a file is not seen, and what can be done about it. When the reason goes away, the file opens by itself. */
export function NotShown({ why, action }: NotShownProps) {
  const [title, words] = why === "no_connection" ? [text.problem.noConnection.replace(/\.$/, ""), text.connection.neverText] : text.papers.why[why];
  return (
    <div role="status" className="scroller min-h-0 flex-1 bg-card p-5">
      <Message title={title} action={action}>
        {words}
      </Message>
    </div>
  );
}

/** Nothing for the first moment, because most files are there before it is over. */
export function Coming() {
  return (
    <div role="status" aria-label={text.papers.coming} className="flex min-h-0 flex-1 items-center justify-center bg-sunken">
      <span className="flex animate-fade-late gap-1.5">
        {[0, 1, 2].map((dot) => (
          <span key={dot} className="size-1.5 animate-breathe rounded-full bg-muted-foreground" style={{ animationDelay: `${dot * 180}ms` }} />
        ))}
      </span>
    </div>
  );
}
