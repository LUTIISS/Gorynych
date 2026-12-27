import { Link } from "wouter";
import { language } from "@/lib/language";
import { text } from "@/text";
import { FreshBiscuit } from "./biscuits";
import type { Both, Version } from "./versions";

/** In the language of the person. */
export const own = ([ru, en]: Both) => (language === "en" ? en : ru);

/** What one version has brought: the large things on gingerbreads, and the small ones to go with the tea. */
export function VersionPieces({ version: { pieces, also = [] } }: { version: Version }) {
  const words = text.fresh;
  return (
    <div className="flex flex-col gap-5">
      <ul className="flex flex-col gap-4">
        {pieces.map(({ icon, title, text: more, to }) => (
          <li key={title[1]} className="flex gap-3.5">
            <FreshBiscuit icon={icon} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-balance">{own(title)}</p>
              <p className="mt-0.5 text-pretty text-soft-foreground">
                {own(more)}{" "}
                {to ? (
                  <Link
                    href={to}
                    aria-label={words.showOf(own(title))}
                    className="rounded-sm whitespace-nowrap text-foreground underline decoration-current/45 underline-offset-4 pointer-coarse:py-3"
                  >
                    {words.show}
                  </Link>
                ) : null}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {also.length > 0 ? (
        <div>
          <p className="text-small text-muted-foreground">{words.also}</p>
          <ul className="mt-1.5 flex list-disc flex-col gap-1 ps-4.5 text-small text-soft-foreground marker:text-muted-foreground">
            {also.map((words) => (
              <li key={words[1]}>{own(words)}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
