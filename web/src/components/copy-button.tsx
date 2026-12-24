import { Check, Copy } from "lucide-react";
import { type ComponentProps, type MouseEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

interface CopyButtonProps extends Omit<ComponentProps<typeof Button>, "value" | "variant" | "size"> {
  /** What is copied, or how. That says whether it has worked. */
  value: string | (() => Promise<boolean>);
  label: string;
  /** Shows the label next to the icon. */
  worded?: boolean;
}

export function CopyButton({ value, label, worded, onClick, ...props }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async (event: MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (await (typeof value === "string" ? copyText(value) : value())) setCopied(true);
    else showNotice(text.common.copyFailed);
  };

  const words = copied ? text.common.copied : label;
  return (
    <>
      <Button
        variant={worded ? "secondary" : "ghost"}
        size={worded ? "md" : "icon"}
        {...props}
        onClick={copy}
        aria-label={worded ? undefined : words}
      >
        {copied ? <Check className="text-success" /> : <Copy />}
        {worded ? <span aria-live="polite">{words}</span> : null}
      </Button>
      {/* The other name of a button that has the focus already is not read out everywhere */}
      {worded ? null : (
        <span role="status" className="sr-only">
          {copied ? words : null}
        </span>
      )}
    </>
  );
}
