import { type ReactNode, useMemo } from "react";
import { useLocation } from "wouter";
import { Marked } from "@/components/marked";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/cn";
import { useChoice } from "@/lib/use-choice";
import { marksOf } from "@/lib/words";
import type { Arrived } from "@/settings/arrival";
import { findSettings, idOf, type Place } from "@/settings/find";
import { groups, icons, settingsAddress } from "@/settings/map";
import { Tile } from "@/settings/tile";
import { useIsThere } from "@/settings/use-sections";
import { text } from "@/text";

/** Where it stands: a line on its page, and a page in its group. */
const placeOf = ({ section, line }: Place) =>
  line ? text.setup.names[section] : text.setup.groups[groups.find(({ sections }) => (sections as readonly string[]).includes(section))!.id];

interface FinderProps {
  /** They are kept by whoever shows the list, so a step back from a found line leads to the same answers. */
  words: string;
  onWords(words: string): void;
  /** Beside a page, in the small letters of a sidebar. */
  isTight?: boolean;
  /** The list. While something is typed, what was found stands in its place. */
  children: ReactNode;
}

export function Finder({ words, onWords, isTight, children }: FinderProps) {
  const [, navigate] = useLocation();
  const isThere = useIsThere();
  const found = useMemo(() => findSettings(words, { isThere: ({ section }) => isThere(section), nearly: true }), [words, isThere]);
  const open = (place: Place | undefined) => {
    if (!place) return;
    navigate(settingsAddress(place.section, place.line), { state: { fromList: true, at: Date.now() } satisfies Arrived });
  };
  const choice = useChoice(found.length, (at) => open(found[at]));
  const isEmpty = words.trim() === "";
  const setup = text.setup;
  return (
    <div className={cn("flex flex-col", isTight ? "gap-3" : "gap-5")}>
      <SearchField
        label={setup.search}
        value={words}
        onChange={(next) => {
          onWords(next);
          choice.reset();
        }}
        tight={isTight}
        {...(isEmpty ? undefined : choice.field)}
        enterKeyHint="go"
      />
      {isEmpty ? (
        children
      ) : found.length === 0 ? (
        <div role="status" className={cn(isTight ? "px-2.5 text-small" : "px-4")}>
          <p className="font-medium">{setup.searchNothing}</p>
          <p className="mt-1 text-small text-pretty text-muted-foreground">{setup.searchNothingText}</p>
        </div>
      ) : (
        <>
          <ul {...choice.list} aria-label={setup.search} className={cn(!isTight && "overflow-hidden rounded-xl border bg-card")}>
            {found.map((place, at) => (
              <li
                key={idOf(place)}
                {...choice.option(at)}
                onClick={() => open(place)}
                className={cn(
                  "group/item flex cursor-pointer items-center",
                  isTight ? "min-h-row gap-2.5 rounded-lg px-2.5 py-1.5 text-small" : "gap-3 ps-3.5",
                  // A finger chooses by itself, and a row that is lit before it has touched anything says nothing.
                  choice.active === at && "pointer-fine:bg-hover",
                )}
              >
                <Found place={place} words={words} isTight={isTight} />
              </li>
            ))}
          </ul>
          <p role="status" className="sr-only">
            {setup.searchFound(found.length)}
          </p>
        </>
      )}
    </div>
  );
}

function Found({ place, words, isTight }: { place: Place; words: string; isTight?: boolean }) {
  const Icon = icons[place.section];
  const name = place.name(text);
  return (
    <>
      {isTight ? <Icon aria-hidden="true" className="size-4 shrink-0 self-start text-muted-foreground" /> : <Tile icon={Icon} />}
      <span className={cn("min-w-0 flex-1", !isTight && "flex min-h-12 flex-col justify-center border-t py-1.5 pe-3 group-first/item:border-transparent")}>
        <span className="block text-pretty">
          <Marked text={name} marks={marksOf(name, words)} />
        </span>
        <span className="block text-small text-muted-foreground">{placeOf(place)}</span>
      </span>
    </>
  );
}
