import { useId, useState } from "react";
import type { TaskComment, TaskText } from "@/api/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { ago, moment } from "@/lib/time";
import { tall } from "@/overview/row";
import { text } from "@/text";
import { Written } from "./written";

/** Beside other quiet words, and not a part of a text. */
export const quietLink = "rounded-sm underline underline-offset-2 hover:text-foreground";

interface TalkProps {
  read: TaskText;
  /** The address of the repository on the web. */
  repository: string;
}

/** What was said about a task, the oldest first. */
export function Talk({ read: { task, comments, earlier }, repository }: TalkProps) {
  const now = useNow();
  const words = text.task;
  if (comments.length + earlier === 0) return null;
  return (
    <section aria-label={words.talk} className="border-t pt-4">
      <h3 className="flex items-baseline gap-2 text-small font-medium">
        {words.talk}
        <span className="font-normal text-muted-foreground tabular-nums">{comments.length + earlier}</span>
      </h3>
      {earlier > 0 ? (
        <p className="mt-2 text-small text-muted-foreground">
          <a href={task.url} target="_blank" rel="noreferrer" className={cn(quietLink, tall)}>
            {words.earlier(earlier)}
          </a>
        </p>
      ) : null}
      <ol className="mt-3 flex flex-col gap-4">
        {comments.map((one) => (
          <Said key={one.id} said={one} now={now} repository={repository} />
        ))}
      </ol>
    </section>
  );
}

const colours = { approved: "text-success", changes: "text-warning" };

function Said({ said: { author, bot, at, body, verdict }, now, repository }: { said: TaskComment; now: number; repository: string }) {
  const words = text.task;
  const id = useId();
  const hasWords = body.trim() !== "";
  // Programs write long reports into every pull request, and people write to each other.
  const [isOpen, setOpen] = useState(!bot);
  return (
    <li>
      <p className="flex flex-wrap items-baseline gap-x-2 text-small">
        <span className="font-medium">{author ?? words.nobody}</span>
        {bot ? <span className="text-muted-foreground">{words.bot}</span> : null}
        {verdict ? <span className={colours[verdict]}>{words.verdicts[verdict]}</span> : null}
        <time dateTime={at} title={moment(at, now)} className="text-muted-foreground tabular-nums">
          {ago(at, now)}
        </time>
        {bot && hasWords ? (
          <Button
            variant="ghost"
            size="compact"
            aria-expanded={isOpen}
            aria-controls={id}
            onClick={() => setOpen(!isOpen)}
            className="-my-2 h-7 px-2 font-normal text-muted-foreground pointer-coarse:h-control"
          >
            {isOpen ? words.fold : words.unfold}
          </Button>
        ) : null}
      </p>
      <div id={id} hidden={!isOpen} className="mt-1">
        {isOpen && hasWords ? <Written source={body} repository={repository} /> : null}
      </div>
    </li>
  );
}
