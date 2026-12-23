import { Component, type ReactNode } from "react";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { text } from "@/text";

/** A mistake in one page must not leave an empty screen. The rest of the frame goes on working. */
export class Broken extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div role="alert" className="p-5 pt-10 md:p-10">
        <Message
          title={text.page.crashed}
          action={<Button onClick={() => window.location.reload()}>{text.page.reload}</Button>}
        >
          {text.page.crashedText}
        </Message>
      </div>
    );
  }
}
