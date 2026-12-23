import { RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { text } from "@/text";

interface MessageProps {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/** An empty place that says what goes here and how to begin. */
export function Message({ title, children, action, className }: MessageProps) {
  return (
    <div className={cn("flex flex-col items-start gap-4", className)}>
      <div className="flex max-w-read flex-col gap-1">
        <h2 className="text-title font-semibold">{title}</h2>
        {children ? <p className="text-soft-foreground">{children}</p> : null}
      </div>
      {action}
    </div>
  );
}

interface FailureProps {
  title: string;
  problem?: string;
  onRetry(): void;
  className?: string;
}

export function Failure({ title, problem, onRetry, className }: FailureProps) {
  return (
    <div role="alert" className={className}>
      <Message
        title={title}
        action={
          <Button onClick={onRetry}>
            <RotateCw />
            {text.common.retry}
          </Button>
        }
      >
        {problem}
      </Message>
    </div>
  );
}

/** Stands in for a list while it loads, with the height of real rows. */
export function SkeletonRows({ count, className }: { count: number; className?: string }) {
  return (
    <div role="status" aria-label={text.common.loading} className="flex flex-col gap-2">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={cn("skeleton h-14", className)} />
      ))}
    </div>
  );
}
