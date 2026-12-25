import { Component, type ErrorInfo, type ReactNode, Suspense, useEffect, useState } from "react";
import { readApp } from "@/api/calls";
import { CopyButton } from "@/components/copy-button";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { chatHere, detailsOf, report, type Trouble, troubleOf } from "@/state/trouble";
import { text } from "@/text";

interface BrokenProps {
  /** A short word for the log. */
  where: string;
  children: ReactNode;
  /** What stands there instead. Without it this is a whole page. */
  instead?(trouble: Trouble, again: () => void): ReactNode;
}

interface BrokenState {
  trouble?: Trouble;
  /** It was drawn anew by itself. */
  tried: boolean;
}

/**
 * A mistake takes nothing with it but the piece it happens in: the rest goes on working. The first time the piece is drawn anew at
 * once, because the page may only have been changed by somebody else, a translation for example, and is whole again then.
 */
export class Broken extends Component<BrokenProps, BrokenState> {
  override state: BrokenState = { tried: false };

  static getDerivedStateFromError(error: unknown): Partial<BrokenState> {
    return { trouble: troubleOf("", error) };
  }

  override componentDidCatch(error: unknown, { componentStack }: ErrorInfo) {
    const trouble = troubleOf(this.props.where, error, componentStack ?? "");
    if (this.state.tried) report(trouble);
    this.setState({ trouble: this.state.tried ? trouble : undefined, tried: true });
  }

  again = () => this.setState({ trouble: undefined, tried: false });

  override render() {
    const { trouble } = this.state;
    const { children, instead } = this.props;
    if (!trouble) return children;
    return instead ? instead(trouble, this.again) : <BrokenPage trouble={trouble} />;
  }
}

/**
 * Something beside the work, a companion or a present. It is loaded later, from a file that a newer version may not have any more, and
 * when it does not come or breaks, only it is missing.
 */
export function Extra({ where, children }: { where: string; children: ReactNode }) {
  return (
    <Broken where={where} instead={() => null}>
      <Suspense>{children}</Suspense>
    </Broken>
  );
}

function BrokenPage({ trouble }: { trouble: Trouble }) {
  return (
    <div role="alert" className="scroller min-h-0 flex-1 p-5 pt-10 md:p-10">
      <Message
        title={text.page.crashed}
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => window.location.reload()}>
              {text.page.reload}
            </Button>
            <CopyDetails trouble={trouble} />
            <ToPlain />
          </div>
        }
      >
        {text.page.crashedText}
      </Message>
      <WhatBroke trouble={trouble} className="mt-6 max-w-read" />
    </div>
  );
}

/** In the words of the browser: they say little to the person, and everything to whoever repairs it. */
export function WhatBroke({ trouble, className }: { trouble: Trouble; className?: string }) {
  return <p className={`text-small text-muted-foreground wrap-anywhere ${className ?? ""}`}>{trouble.what}</p>;
}

export function CopyDetails({ trouble }: { trouble: Trouble }) {
  const [version, setVersion] = useState("");
  useEffect(() => {
    readApp().then(
      (facts) => setVersion(facts.version),
      () => {},
    );
  }, []);
  return <CopyButton worded value={detailsOf(trouble, version)} label={text.page.copyDetails} />;
}

/** The service writes that page by itself, without any of ours. So it opens as well when this one does not. */
function ToPlain() {
  const chat = chatHere();
  return (
    <Button asChild variant="ghost">
      <a href={chat ? `/state/chat/${chat}` : "/state"}>{chat ? text.page.plainChat : text.page.whatIsBroken}</a>
    </Button>
  );
}
