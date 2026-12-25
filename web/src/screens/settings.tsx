import { BookOpen, ChevronRight, Cookie, Folder, Gauge, type LucideIcon, MonitorSmartphone, Shirt } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "wouter";
import type { Mode } from "@/api/types";
import { BoundsSettings } from "@/bounds/bounds-settings";
import { BubblesSettings } from "@/bubbles/bubbles-settings";
import { RepeatsSettings } from "@/clock/repeats-settings";
import { ModeWords } from "@/components/mode-button";
import { ContextSettings } from "@/context/context-settings";
import { CopiesSettings } from "@/copies/copies-settings";
import { cn } from "@/lib/cn";
import { onThisMac } from "@/lib/link";
import { allModes } from "@/lib/modes";
import { inApp } from "@/lib/windows";
import { NewsHere } from "@/news/news-here";
import { ProfileSettings } from "@/profile/profile-settings";
import { AllowedSettings } from "@/settings/allowed-settings";
import { AppSettings, useApp } from "@/settings/app-settings";
import { KeySettings } from "@/settings/key-settings";
import { LookSettings } from "@/settings/look-settings";
import { Section } from "@/settings/parts";
import { TerminalSettings } from "@/sessions/bring/terminal-settings";
import { Screen } from "@/shell/screen";
import { SkillsSettings } from "@/slash/skills-settings";
import { useData } from "@/state/data";
import { readMode } from "@/state/new-chat";
import { oneOf, setSettings, useSetting } from "@/state/settings";
import { RolesSettings } from "@/together/roles-settings";
import { modeNames, text } from "@/text";
import { VoiceSettings } from "@/voice/voice-settings";

const sections = [
  { id: "profile", title: text.profile.title },
  { id: "look", title: text.setup.look },
  { id: "chats", title: text.setup.newChats },
  { id: "bounds", title: text.bounds.title },
  { id: "context", title: text.context.title },
  { id: "terminal", title: text.sessions.title },
  { id: "roles", title: text.roles.title },
  { id: "skills", title: text.slash.section },
  { id: "bubbles", title: text.bubbles.title },
  { id: "clock", title: text.clock.title },
  { id: "voice", title: text.setup.voice },
  { id: "notices", title: text.setup.notices },
  { id: "keys", title: text.setup.keys },
  { id: "copies", title: text.copies.title },
  { id: "app", title: text.setup.app },
] as const;

type SectionId = (typeof sections)[number]["id"];
const FIRST = sections[0].id;

/** Every change counts at once. If the Mac does not take it, the old value comes back with a word about it. */
export function SettingsScreen() {
  const app = useApp();
  const { current, goTo } = useSections();
  const title = (id: SectionId) => sections.find((section) => section.id === id)!.title;
  return (
    <Screen title={text.setup.title}>
      <div className="flex flex-col gap-8 md:grid md:grid-cols-[11rem_minmax(0,1fr)] md:items-start md:gap-10">
        <Places className="md:hidden" />
        <nav aria-label={text.setup.sections} className="sticky top-6 max-md:hidden">
          <ul className="flex flex-col gap-0.5">
            {sections.map(({ id, title }) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  onClick={(event) => {
                    event.preventDefault();
                    goTo(id);
                    sectionOf(id)?.querySelector("h2")?.focus({ preventScroll: true });
                    window.history.replaceState(window.history.state, "", `#${id}`);
                  }}
                  aria-current={current === id ? "true" : undefined}
                  className="flex min-h-row items-center rounded-lg px-3 text-small text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground aria-[current=true]:bg-raised aria-[current=true]:font-medium aria-[current=true]:text-foreground"
                >
                  {title}
                </a>
              </li>
            ))}
          </ul>
          <ul className="mt-3 flex flex-col gap-0.5 border-t pt-3">
            {places
              // The section above has the same name and leads there.
              .filter(({ href }) => href !== "/skills")
              .map(({ href, label, icon: Icon }) => (
                <li key={href}>
                  <Link
                    href={href}
                    className="flex min-h-row items-center gap-2 rounded-lg px-3 text-small text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground"
                  >
                    <Icon className="size-4" />
                    {label}
                  </Link>
                </li>
              ))}
          </ul>
        </nav>
        <div className="flex min-w-0 flex-col gap-10 *:scroll-mt-4 md:max-w-read md:gap-12">
          <Section id="profile" title={title("profile")}>
            <ProfileSettings />
          </Section>
          <Section id="look" title={title("look")}>
            <LookSettings />
          </Section>
          <Section id="chats" title={title("chats")}>
            <NewChats />
            <AllowedSettings />
          </Section>
          <Section id="bounds" title={title("bounds")}>
            <BoundsSettings />
          </Section>
          <Section id="context" title={title("context")}>
            <ContextSettings />
          </Section>
          <Section id="terminal" title={title("terminal")}>
            <TerminalSettings />
          </Section>
          <Section id="roles" title={title("roles")}>
            <RolesSettings />
          </Section>
          <Section id="skills" title={title("skills")}>
            <SkillsSettings />
          </Section>
          <Section id="bubbles" title={title("bubbles")}>
            <BubblesSettings />
          </Section>
          <Section id="clock" title={title("clock")}>
            <RepeatsSettings />
          </Section>
          <Section id="voice" title={title("voice")}>
            <VoiceSettings />
          </Section>
          <Section id="notices" title={title("notices")}>
            <Notices shown={app.facts?.window?.notices} known={app.facts?.window !== undefined} />
          </Section>
          {/* A phone has no keys to press */}
          <Section id="keys" title={title("keys")} className="max-md:pointer-coarse:hidden">
            <KeySettings />
          </Section>
          <Section id="copies" title={title("copies")}>
            <CopiesSettings />
          </Section>
          <Section id="app" title={title("app")}>
            <AppSettings {...app} />
          </Section>
        </div>
      </div>
    </Screen>
  );
}

function NewChats() {
  const mode = useSetting("mode", readMode);
  return (
    <Choice<Mode>
      label={text.setup.mode}
      hint={text.setup.modeText}
      value={mode}
      options={allModes}
      nameOf={(one) => modeNames[one]}
      onChange={(one) => void setSettings({ mode: one })}
    >
      {(one, hintId) => <ModeWords mode={one} hintId={hintId} />}
    </Choice>
  );
}

const noticeKinds = ["all", "asks", "none"] as const;
type NoticeKind = (typeof noticeKinds)[number];

function Notices({ shown, known }: { shown: boolean | undefined; known: boolean }) {
  const kind = useSetting("notices", oneOf(noticeKinds, "all"));
  const words = text.setup;
  const atHome = onThisMac();
  const hint = !atHome ? text.news.everywhere : inApp() ? undefined : words.noticesOnMac;
  return (
    <>
      {/* The app on the Mac has notices of its own */}
      {atHome ? null : <NewsHere />}
      {known && shown === false && kind !== "none" ? (
        <p className="rounded-lg bg-warning-tint px-3 py-2 text-small text-warning">{words.noticesOff}</p>
      ) : null}
      <Choice<NoticeKind>
        label={words.noticesAbout}
        hint={known && shown === undefined ? words.noticesUnasked : hint}
        value={kind}
        options={noticeKinds}
        nameOf={(one) => words.noticeKinds[one]}
        onChange={(one) => void setSettings({ notices: one === "all" ? null : one })}
      >
        {(one, hintId) => (
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{words.noticeKinds[one]}</span>
            <span id={hintId} className="mt-0.5 block text-muted-foreground">
              {words.noticeHints[one]}
            </span>
          </span>
        )}
      </Choice>
    </>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  hint?: string;
  value: T;
  options: readonly T[];
  nameOf(value: T): string;
  onChange(value: T): void;
  children(value: T, hintId: string): ReactNode;
}

/** One of several, each with a line about what it means. */
function Choice<T extends string>({ label, hint, value, options, nameOf, onChange, children }: ChoiceProps<T>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      {hint ? <p className="text-small text-muted-foreground">{hint}</p> : null}
      <div role="radiogroup" aria-label={label} className="divide-y rounded-xl border bg-card text-small">
        {options.map((one) => (
          <label
            key={one}
            className="relative flex cursor-pointer items-start gap-3 px-4 py-3 first:rounded-t-xl last:rounded-b-xl has-focus-visible:outline-2 has-focus-visible:outline-ring"
          >
            {children(one, `${id}-${one}`)}
            <input
              type="radio"
              name={id}
              value={one}
              aria-label={nameOf(one)}
              aria-describedby={`${id}-${one}`}
              checked={one === value}
              onChange={() => onChange(one)}
              className="size-5 shrink-0 cursor-pointer appearance-none self-center rounded-full border border-input outline-none checked:border-6 checked:border-primary"
            />
          </label>
        ))}
      </div>
    </div>
  );
}

const places: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/accounts", label: text.nav.accounts, icon: Gauge },
  { href: "/projects", label: text.nav.projects, icon: Folder },
  { href: "/skills", label: text.library.title, icon: BookOpen },
  { href: "/devices", label: text.nav.devices, icon: MonitorSmartphone },
  { href: "/wardrobe", label: text.wardrobe.title, icon: Shirt },
  { href: "/chronicle", label: text.chronicle.title, icon: Cookie },
];

/** On a phone this page is also the way to the others. */
function Places({ className }: { className?: string }) {
  const projects = useData((data) => data.projects.length);
  return (
    <ul aria-label={text.nav.label} className={cn("flex flex-col divide-y rounded-xl border bg-card", className)}>
      {places
        // The subscriptions have a tab of their own.
        .filter(({ href }) => href !== "/accounts")
        .map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-12 items-center gap-3 px-4">
              <Icon className="size-5 text-muted-foreground" />
              <span className="flex-1">{label}</span>
              {href === "/projects" && projects > 0 ? (
                <span className="text-muted-foreground tabular-nums">{projects}</span>
              ) : null}
              <ChevronRight className="size-4 text-muted-foreground" />
            </Link>
          </li>
        ))}
    </ul>
  );
}

const sectionOf = (id: string) => document.querySelector<HTMLElement>(`[data-section="${CSS.escape(id)}"]`);

/** The section that is read right now, and the way to another one. */
function useSections(): { current: string; goTo(id: string): void } {
  const [current, setCurrent] = useState<string>(FIRST);
  /** The last sections are too short to reach the top, so the one that was asked for is remembered until the next scroll. */
  const asked = useRef<string>(undefined);
  /** Held in place until the person scrolls: the lists above it may still be coming, or there was no room for it yet. */
  const goal = useRef<string>(undefined);

  const goTo = useCallback((id: string) => {
    const section = sectionOf(id);
    if (!section) return;
    asked.current = id;
    goal.current = id;
    setCurrent(id);
    section.scrollIntoView({ block: "start" });
  }, []);

  useEffect(() => {
    goTo(window.location.hash.slice(1));
    const view = sectionOf(FIRST)?.closest(".scroller");
    if (!view) return;
    const look = () => {
      if (asked.current) {
        asked.current = undefined;
        return;
      }
      const { top, height } = view.getBoundingClientRect();
      const all = [...view.querySelectorAll<HTMLElement>("[data-section]")].filter((one) => one.offsetHeight > 0);
      const atEnd = view.scrollHeight - view.clientHeight - view.scrollTop <= 2;
      const reached = all.filter((one) => one.getBoundingClientRect().top <= top + height / 3);
      setCurrent((atEnd ? all : reached).at(-1)?.dataset.section ?? FIRST);
    };
    view.addEventListener("scroll", look, { passive: true });
    const letGo = () => {
      goal.current = undefined;
    };
    const hands = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const kind of hands) view.addEventListener(kind, letGo, { passive: true });
    // A list has come and has moved the sections under the eyes of the person, without any scrolling.
    const size = new ResizeObserver(() => (goal.current ? goTo(goal.current) : look()));
    if (view.firstElementChild) size.observe(view.firstElementChild);
    return () => {
      view.removeEventListener("scroll", look);
      for (const kind of hands) view.removeEventListener(kind, letGo);
      size.disconnect();
    };
  }, [goTo]);

  return { current, goTo };
}
