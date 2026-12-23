import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

interface CopyButtonProps {
  value: string;
  label: string;
  /** Shows the label next to the icon. */
  worded?: boolean;
  className?: string;
}

export function CopyButton({ value, label, worded, className }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    if (await copyText(value)) setCopied(true);
    else showNotice(text.common.copyFailed);
  };

  const words = copied ? text.common.copied : label;
  return (
    <Button
      variant={worded ? "secondary" : "ghost"}
      size={worded ? "md" : "icon"}
      onClick={copy}
      aria-label={worded ? undefined : words}
      className={className}
    >
      {copied ? <Check className="text-success" /> : <Copy />}
      {worded ? <span aria-live="polite">{words}</span> : null}
    </Button>
  );
}
