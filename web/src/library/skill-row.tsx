import { memo } from "react";
import { Link } from "wouter";
import type { Kept } from "@/api/types";
import { Marked } from "@/components/marked";
import { ProviderMark } from "@/components/provider-mark";
import { cn } from "@/lib/cn";
import { shortAgo } from "@/lib/time";
import { marksOf } from "@/lib/words";
import { programsOf } from "@/library/find";
import { providerNames, text } from "@/text";

interface SkillRowProps {
  skill: Kept;
  /** Whose it is. Missing when all of them are the person's own. */
  of?: string;
  href: string;
  isOpen: boolean;
  isUnsaved: boolean;
  /** What was looked for. */
  words: string;
  now: number;
}

/**
 * A row out of sight is not drawn, and this is the room it takes: its three lines and the gaps between them. It has to be
 * exact, or a long list would stand elsewhere after somebody has come back to it.
 */
const unseen =
  "[content-visibility:auto] [contain-intrinsic-height:auto_calc(var(--type-body-line)_+_var(--type-small-line)_+_1.25rem)]";

/** One skill in the list: what it is for, whose it is and who knows it, and how much has happened to it. */
export const SkillRow = memo(function SkillRow({ skill, of, href, isOpen, isUnsaved, words, now }: SkillRowProps) {
  const { name, description, changedAt, versions, apart, command } = skill;
  const programs = programsOf(skill);
  const word = text.library;
  return (
    <Link
      href={href}
      state={{ fromList: true }}
      aria-current={isOpen ? "page" : undefined}
      className={cn(
        "flex min-w-0 scroll-mt-(--above) flex-col gap-0.5 rounded-lg px-2.5 py-2 transition-colors duration-150",
        unseen,
        isOpen ? "bg-selected" : "hover:bg-hover",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 truncate font-medium">
          <Marked text={name} marks={marksOf(name, words)} />
        </span>
        {isUnsaved ? <span title={word.unsaved} className="size-2 shrink-0 rounded-full bg-warning-mark" /> : null}
        <span className="ms-auto flex shrink-0 items-center gap-1">
          {programs.map((program) => (
            <ProviderMark key={program} provider={program} className="size-3.5" />
          ))}
        </span>
      </span>
      <span className="truncate text-small text-muted-foreground">
        {description ? <Marked text={description} marks={marksOf(description, words)} /> : word.withoutDescription}
      </span>
      <span className="flex min-w-0 gap-x-3 text-label text-muted-foreground tabular-nums">
        {of ? <span className="min-w-0 truncate">{of}</span> : null}
        {command ? <span>{word.command}</span> : null}
        <span className="shrink-0">{word.versions(versions)}</span>
        <time dateTime={changedAt} className="shrink-0">
          {shortAgo(changedAt, now)}
        </time>
        {apart ? <span className="shrink-0 font-medium text-warning">{word.apart}</span> : null}
        <span className="sr-only">
          {[...programs.map((program) => providerNames[program]), isUnsaved ? word.unsaved : ""].filter(Boolean).join(", ")}
        </span>
      </span>
    </Link>
  );
});
