import { ExternalLink } from "lucide-react";
import type { Login } from "@/api/types";
import { CopyButton } from "@/components/copy-button";
import { Step } from "@/components/step";
import { Button } from "@/components/ui/button";
import { text } from "@/text";

/** The code comes first: on a phone it has to be copied before the page is left. */
export function ShowCode({ login, url }: { login: Login; url: string }) {
  return (
    <ol className="flex flex-col gap-5">
      {login.userCode ? (
        <Step number={1} title={text.signIn.takeStep}>
          <div className="flex items-center justify-between gap-2 rounded-lg border bg-sunken py-1 ps-4 pe-1">
            <code className="font-mono text-heading tracking-code select-all">{login.userCode}</code>
            <CopyButton value={login.userCode} label={text.signIn.copyCode} />
          </div>
        </Step>
      ) : null}
      <Step number={login.userCode ? 2 : 1} title={text.signIn.typeStep}>
        <PageLink url={url} />
        <Waiting>{text.signIn.waiting}</Waiting>
      </Step>
    </ol>
  );
}

export function PageLink({ url }: { url: string }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="primary">
          <a href={url} target="_blank" rel="noopener noreferrer">
            <ExternalLink />
            {text.signIn.open}
          </a>
        </Button>
        <CopyButton value={url} label={text.signIn.copyLink} worded />
      </div>
      <p className="text-small text-muted-foreground">{text.signIn.anyDevice}</p>
    </div>
  );
}

export function Waiting({ children }: { children: string }) {
  return (
    <p role="status" className="flex min-h-control items-center gap-2.5 text-small text-muted-foreground">
      <span className="size-1.5 shrink-0 animate-breathe rounded-full bg-current" />
      {children}
    </p>
  );
}

export function Failed({ problem, onRetry }: { problem?: string; onRetry(): void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-4">
      <div>
        <p className="font-medium">{text.signIn.failed}</p>
        {problem ? <p className="mt-1 text-soft-foreground wrap-anywhere">{problem}</p> : null}
      </div>
      <Button variant="primary" onClick={onRetry}>
        {text.signIn.again}
      </Button>
    </div>
  );
}
