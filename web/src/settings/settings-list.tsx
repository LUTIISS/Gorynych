import { ChevronRight, TriangleAlert } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { Link } from "wouter";
import { Pill } from "@/components/ui/pill";
import { cn } from "@/lib/cn";
import { icons, isOwnPage, type SettingsSection, settingsAddress } from "@/settings/map";
import { useNeeds } from "@/settings/needs";
import { Tile } from "@/settings/tile";
import { useSections } from "@/settings/use-sections";
import { Value } from "@/settings/values";
import { text } from "@/text";

/** On a phone: the first page of the settings, in groups, each with how things are at this moment. */
export function PhoneList() {
  const all = useSections();
  return (
    <div className="flex flex-col gap-6">
      <Needs />
      {all.map(({ id, sections }) => (
        <Group key={id} title={text.setup.groups[id]}>
          {sections.map((section) => (
            <PhoneRow key={section} section={section} />
          ))}
        </Group>
      ))}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const name = useId();
  return (
    <section aria-labelledby={name}>
      <h2 id={name} className="mb-1.5 px-4 text-small text-muted-foreground">
        {title}
      </h2>
      <ul className="overflow-hidden rounded-xl border bg-card">{children}</ul>
    </section>
  );
}

const row = "group/row flex items-center gap-3 ps-3.5 transition-colors duration-150 hover:bg-hover active:bg-hover";
/** The line between two rows begins where the words do. */
const rowBody = "flex min-h-12 min-w-0 flex-1 items-center gap-2 border-t py-1.5 pe-3 group-first/item:border-transparent";

const Beta = () => <Pill className="px-2 py-0 text-label">{text.outside.beta}</Pill>;

function PhoneRow({ section }: { section: SettingsSection }) {
  return (
    <li className="group/item">
      <Link href={settingsAddress(section)} state={{ fromList: true }} className={row}>
        <Tile icon={icons[section]} />
        <span className={rowBody}>
          {/* Where both do not fit into one line, the value goes under the name */}
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
            <span className="flex flex-auto items-center gap-2">
              {text.setup.short[section] ?? text.setup.names[section]}
              {section === "devices" ? <Beta /> : null}
            </span>
            <Value of={section} />
          </span>
          <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </span>
      </Link>
    </li>
  );
}

/** What does not work until somebody does something about it. Each line leads to the place where that is done. */
export function Needs({ isTight }: { isTight?: boolean }) {
  const needs = useNeeds();
  if (needs.length === 0) return null;
  return (
    <ul aria-label={text.setup.needs.label} className={cn("overflow-hidden rounded-xl bg-warning-tint text-warning", isTight && "text-small")}>
      {needs.map(({ words, to }) => (
        <li key={words} className="group/item">
          <Link href={to} state={{ fromList: true }} className={cn("flex items-center gap-3", isTight ? "min-h-row px-2.5 py-1.5" : "min-h-12 px-4 py-2")}>
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 text-pretty">{words}</span>
            {isTight ? null : <ChevronRight aria-hidden="true" className="size-4 shrink-0" />}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** On a wide screen: the same at the left, and the page of the chosen one stands beside it. */
export function SideList({ open }: { open: SettingsSection }) {
  const chosen = useRef<HTMLAnchorElement>(null);
  // Whoever has come by a link sees where they are, also when it stands further down.
  useEffect(() => void chosen.current?.scrollIntoView({ block: "nearest" }), [open]);
  return (
    <nav aria-label={text.setup.sections} className="flex flex-col gap-4">
      <Needs isTight />
      {useSections().map(({ id, sections }) => (
        <div key={id}>
          <p className="flex h-7 items-center px-2.5 text-label font-medium tracking-label text-muted-foreground uppercase">{text.setup.groups[id]}</p>
          <ul className="flex flex-col gap-0.5">
            {sections.map((section) => {
              const Icon = icons[section];
              return (
                <li key={section}>
                  <Link
                    ref={open === section ? chosen : undefined}
                    href={settingsAddress(section)}
                    aria-current={open === section ? "page" : undefined}
                    className={cn(
                      "flex min-h-row scroll-my-3 items-center gap-2.5 rounded-lg px-2.5 text-small text-soft-foreground transition-colors duration-150",
                      "hover:bg-hover hover:text-foreground aria-[current=page]:bg-selected aria-[current=page]:font-medium aria-[current=page]:text-foreground",
                    )}
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{text.setup.names[section]}</span>
                    {section === "devices" ? <Beta /> : null}
                    {/* It leads away from here, to a place of its own */}
                    {isOwnPage(section) ? <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" /> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
