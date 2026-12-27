import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { settingsAddress } from "@/settings/map";
import { text } from "@/text";
import { Biscuit } from "./flat";
import { nameOf, rewards } from "./rewards";
import type { Fresh } from "./use-baked";
import { tell } from "./words";

interface BakedProps extends Fresh {
  /** So far from the end of the field, in rem, something stands on its edge already. Nothing: there is no companion who could bring it. */
  beside: number | undefined;
}

/** The companion brings it, and the words lie under him. Without one it is a quiet line. It makes no sound and rings nowhere. */
export default function Baked({ deeds: [deed], deeds, isFirst, isAboutThings, putAway, beside }: BakedProps) {
  const words = text.chronicle;
  if (!deed) return null;
  const told = tell(deed.id, deed);
  const thing = rewards[deed.id];
  const [title, line, to] = isAboutThings
    ? [words.reward.came(deeds.length), words.reward.cameText, settingsAddress("wardrobe")]
    : isFirst
      ? [words.before(deeds.length), `${words.beforeText} ${words.reward.withThem}`, "/chronicle"]
      : [words.baked(told.title), `${told.line} ${words.reward.withIt[thing.kind](nameOf(thing))}`, `/chronicle?open=deed&for=${deed.id}`];

  if (beside === undefined) {
    return (
      <p role="status" className="animate-fade-in px-3.5 text-small md:px-4">
        <Link href={to} onClick={putAway} className="group inline-flex min-h-control items-center gap-2.5">
          <Biscuit id={deed.id} isStill className="w-7 shrink-0" />
          <span className="min-w-0">
            {title}. <span className="text-muted-foreground underline decoration-current/45 underline-offset-4 group-hover:text-foreground">{words.look}</span>
          </span>
        </Link>
      </p>
    );
  }
  return (
    <>
      <span aria-hidden="true" className="absolute bottom-full w-10 animate-fade-in" style={{ insetInlineEnd: `${beside}rem` }}>
        <Biscuit id={deed.id} isStill className="rotate-6" />
      </span>
      <section aria-label={words.title} className="flex animate-fade-in flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border bg-card py-2.5 ps-4 pe-2.5">
        <div role="status" className="min-w-0 flex-1 basis-56">
          <p className="font-medium text-balance">{title}</p>
          <p className="text-small text-balance text-muted-foreground">{line}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button asChild variant="primary" size="compact">
            <Link href={to} onClick={putAway}>
              {words.look}
            </Link>
          </Button>
          <Button variant="ghost" size="compact" onClick={putAway}>
            {words.later}
          </Button>
        </div>
      </section>
    </>
  );
}
