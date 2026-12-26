import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";

interface FootButtonProps {
  label: string;
  disabled: boolean;
  onPress(): void;
  className?: string;
  children: ReactNode;
}

export function FootButton({ label, disabled, onPress, className, children }: FootButtonProps) {
  return (
    <Tip label={label} side="top">
      {/* It stays in the row of the keyboard: the focus must not fall out of the file at its last page */}
      <Button variant="ghost" size="icon" aria-label={label} aria-disabled={disabled} onClick={() => !disabled && onPress()} className={className}>
        {children}
      </Button>
    </Tip>
  );
}
