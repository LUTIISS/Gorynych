import { type ReactNode, useState } from "react";
import { Redirect, useLocation } from "wouter";
import { Broken } from "@/components/broken";
import { cn } from "@/lib/cn";
import { useWidth } from "@/lib/use-width";
import { useArrival } from "@/settings/arrival";
import { Finder } from "@/settings/finder";
import { HOME, movedTo, type SettingsSection, sectionAt, settingsAddress } from "@/settings/map";
import { pages } from "@/settings/pages";
import { PhoneList, SideList } from "@/settings/settings-list";
import { ScreenHeader, useKeptScroll } from "@/shell/screen";
import { text } from "@/text";

/** The list stands beside a page from this width on. A phone shows one of the two. */
const TWO = 700;
const [NARROW, USUAL, FROM] = [248, 288, 1000];

/** Beside the list there is always a page. Until one is chosen it is the first. */
const FIRST: SettingsSection = "notices";

/** Every section has a page and an address of its own. Every change counts at once: if the Mac does not take it, the old value is back. */
export function SettingsScreen() {
  const [path] = useLocation();
  const [page, width] = useWidth();
  const section = sectionAt(path);
  const moved = section ? undefined : movedTo(window.location.hash);
  // Here and not in the list: a step back from a found line leads to the same answers.
  const [words, setWords] = useState("");
  const hasList = width >= TWO;
  const shown = section ?? (hasList ? FIRST : undefined);
  return (
    <div ref={page} className="flex min-h-0 flex-1">
      {/* A link from the time when all of it was one page */}
      {moved ? <Redirect to={settingsAddress(moved) + window.location.search} replace /> : null}
      {width === 0 || moved ? null : hasList ? (
        <div className="flex shrink-0 flex-col border-e" style={{ width: width >= FROM ? USUAL : NARROW }}>
          <div data-head className="shrink-0 px-5 pt-safe-top">
            <p className="flex h-header items-center text-title font-semibold">{text.setup.title}</p>
          </div>
          <Scroller of={HOME} className="px-2.5 pt-0.5">
            <Finder words={words} onWords={setWords} isTight>
              <SideList open={shown ?? FIRST} />
            </Finder>
          </Scroller>
        </div>
      ) : shown ? null : (
        <div className="flex min-w-0 flex-1 flex-col">
          <ScreenHeader title={text.setup.title} />
          <Scroller of={HOME} className="px-4 pt-3">
            <Finder words={words} onWords={setWords}>
              <PhoneList />
            </Finder>
          </Scroller>
        </div>
      )}
      {width > 0 && shown && !moved ? (
        // A page that breaks takes neither the list with it nor the other pages.
        <Broken key={shown} where={`settings-${shown}`}>
          <Page section={shown} hasList={hasList} />
        </Broken>
      ) : null}
    </div>
  );
}

const column = { gutter: "px-4 md:px-8", width: "max-w-read" };

function Page({ section, hasList }: { section: SettingsSection; hasList: boolean }) {
  const Content = pages[section];
  const name = text.setup.names[section];
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ScreenHeader title={name} back={hasList ? undefined : HOME} column={column} />
      <Scroller of={settingsAddress(section)} isPage className="px-4 pt-4 md:px-8 md:pt-6">
        <section aria-label={name} data-section={section} tabIndex={-1} className={cn("mx-auto flex flex-col gap-6 outline-none", column.width)}>
          {Content ? <Content /> : null}
        </section>
      </Scroller>
    </div>
  );
}

/** `isPage`: the address may name a line in it. */
function Scroller({ of, isPage = false, className, children }: { of: string; isPage?: boolean; className?: string; children: ReactNode }) {
  const view = useKeptScroll(of);
  useArrival(view, isPage);
  return (
    // On a phone a word about what was done lies over the lower edge, and the last button of a page has to come out from under it.
    <div ref={view} className={cn("scroller quiet-scrollbar min-h-0 flex-1 pb-28 md:pb-10", className)}>
      {children}
    </div>
  );
}
