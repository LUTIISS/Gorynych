import { CopyButton } from "@/components/copy-button";
import { cn } from "@/lib/cn";
import { linesOfChange } from "@/thread/changes";
import { text } from "@/text";

export function CodeBlock({ source, language }: { source: string; language?: string }) {
  return (
    <div className="overflow-clip rounded-lg border bg-sunken">
      <div className="flex h-control items-center justify-between ps-3.5 text-small text-muted-foreground">
        <span className="min-w-0 truncate">{language ?? text.chat.code}</span>
        <CopyButton value={source} label={text.chat.copyCode} />
      </div>
      <Code label={language ?? text.chat.code} className="px-3.5 pb-3.5 whitespace-pre">
        {source}
      </Code>
    </div>
  );
}

interface CodeProps {
  label: string;
  className?: string;
  children: string;
}

/** Scrolls inside itself, so the keyboard has to be able to reach it. */
export function Code({ label, className, children }: CodeProps) {
  return (
    <pre
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn("quiet-scrollbar overflow-auto overscroll-x-contain font-mono text-small", className)}
    >
      <code>{children}</code>
    </pre>
  );
}

const changeStyles = { added: "bg-success-tint text-success", removed: "bg-danger-tint text-danger" };

/** What a command has printed, or what is changed in a file: long lines wrap, because this is read, not copied. */
export function Output({ label, className, children }: CodeProps) {
  const lines = linesOfChange(children);
  return (
    <pre
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn(
        // Somebody may be asked about this. What lies below the edge has to be seen to be there.
        "quiet-scrollbar shade-around max-h-detail overflow-auto rounded-md border p-3 font-mono text-small",
        "whitespace-pre-wrap wrap-anywhere",
        className,
      )}
    >
      <code>
        {lines
          ? lines.map((line, index) => (
              <span key={index} className={cn("block min-h-[1lh]", line.change && changeStyles[line.change])}>
                {line.text}
              </span>
            ))
          : children}
      </code>
    </pre>
  );
}
