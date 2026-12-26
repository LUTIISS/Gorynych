import { BookOpen, Command as CommandIcon, CornerDownRight, Folder, Search, SquareTerminal } from "lucide-react";
import { Dialog } from "radix-ui";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { useLocation } from "wouter";
import type { Chat, Hit, Kept, Project } from "@/api/types";
import { StatusSlot, useStatus } from "@/components/chat-status";
import { Marked } from "@/components/marked";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { useFocusReturn } from "@/components/ui/dialog";
import { Keys } from "@/components/ui/tooltip";
import { useWords } from "@/lib/address";
import { headsOf, newestFirst, placeName, placeOf } from "@/lib/chats";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { isMac, showCombo } from "@/lib/keys";
import { shortName } from "@/lib/names";
import { shortPath } from "@/lib/path";
import { shortAgo } from "@/lib/time";
import { useChoice } from "@/lib/use-choice";
import { chatAddress, isAlone, openChatWindow, projectAddress, sessionsAddress } from "@/lib/windows";
import { marksOf, matches, withoutSigns } from "@/lib/words";
import { findKept } from "@/library/find";
import { useKnownSkills } from "@/library/shelf";
import { skillAddress } from "@/library/where";
import { useEveryProject } from "@/macs/everywhere";
import { useAgreed, useStands } from "@/overview/brief";
import { type Offer, useOffer } from "@/pasted/act";
import { isSecret } from "@/pasted/read";
import { type Command, useCommands } from "@/search/use-commands";
import { useConversation } from "@/search/use-found";
import type { Arrived } from "@/settings/arrival";
import { findSettings, type Place } from "@/settings/find";
import { icons, isOwnPage, settingsAddress } from "@/settings/map";
import { useIsThere } from "@/settings/use-sections";
import { titleOf } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { text } from "@/text";

const RECENT = 8;
const BY_TITLE = 6;
const BY_PROJECT = 4;
const BY_SKILL = 4;
const BY_SETTING = 5;

interface SearchDialogProps {
  open: boolean;
  /** The words it opens with. They live in the address, so a step back from a found message leads to the same list. */
  words: string;
  onWords(words: string): void;
  onClose(): void;
  /** Closes, and does something once the page under the search is the page again. */
  onLeave(then: () => void): void;
}

/** One surface for finding: in the middle of a wide screen, over the whole of a phone. */
export function SearchDialog({ open, onClose, ...content }: SearchDialogProps) {
  // Opened again while it still fades away, it begins anew, without the words of the last time.
  const [turn, setTurn] = useState({ open, count: 0 });
  if (turn.open !== open) setTurn({ open, count: open ? turn.count + 1 : turn.count });
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-x-0 top-app-top flex h-app justify-center bg-veil data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in md:p-6 md:pt-24">
          <Panel>
            <Surface key={turn.count} {...content} onClose={onClose} />
          </Panel>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Panel({ children }: { children: ReactNode }) {
  const returnFocus = useFocusReturn();
  return (
    <Dialog.Content
      aria-describedby={undefined}
      onCloseAutoFocus={returnFocus}
      className={cn(
        "flex h-full w-full min-w-0 flex-col bg-card pt-safe-top text-body outline-none",
        "md:h-fit md:max-h-full md:max-w-palette md:rounded-2xl md:border md:pt-0 md:shadow-soft",
        "data-[state=closed]:animate-fade-out data-[state=open]:animate-pop-in",
      )}
    >
      <Dialog.Title className="sr-only">{text.search.title}</Dialog.Title>
      {children}
    </Dialog.Content>
  );
}

/** The pages with the list of chats. A step back leads there. */
const isList = (path: string) => path === "/" || path === "/chats";

type Item =
  | { kind: "chat"; chat: Chat }
  | { kind: "project"; project: Project }
  | { kind: "skill"; skill: Kept }
  | { kind: "command"; command: Command }
  | { kind: "setting"; place: Place }
  | { kind: "offer"; offer: Offer }
  | { kind: "hit"; hit: Hit; chat: Chat };

function Surface({ words: kept, onWords, onClose, onLeave }: Omit<SearchDialogProps, "open">) {
  const [path, navigate] = useLocation();
  const ready = useData((data) => data.ready);
  const chats = useData((data) => data.chats);
  const projects = useData((data) => data.projects);
  const now = useNow();
  const keep = useCallback((next: string) => onWords(isSecret(next) ? "" : next), [onWords]);
  const [words, setWords] = useWords(kept, keep);
  // A link is no word to look for: it says itself what it leads to. The code in one goes nowhere before somebody presses.
  const alone = isAlone();
  const meant = useOffer(words);
  // A window of one chat leads nowhere.
  const offer = alone ? undefined : meant;
  const { found, looking, tooShort, problem, again } = useConversation(offer ? "" : words);
  const empty = words.trim() === "";

  const agreed = useAgreed();
  const byTitle = useMemo(() => {
    const live = chats.filter((chat) => placeOf(chat) !== "trash").toSorted(newestFirst);
    const named = live.filter((chat) => matches(chat.title, words));
    // Also by the line that says where it stands: "waits for the key" is what one remembers of it.
    const standing = live.filter((chat) => agreed && matches(chat.stands ?? "", words) && !named.includes(chat));
    const shown = empty
      ? live.filter((chat) => !chat.archived).slice(0, RECENT)
      : [...named, ...standing].slice(0, BY_TITLE);
    return shown.map((chat) => ({ kind: "chat" as const, chat }));
  }, [chats, words, empty, agreed]);
  const byProject = useMemo<Item[]>(() => {
    // A project leads to its page, and a window of one chat has none.
    if (empty || alone) return [];
    const shown = projects.filter(({ name }) => matches(name, words)).slice(0, BY_PROJECT);
    return shown.map((project) => ({ kind: "project", project }));
  }, [projects, words, empty, alone]);
  const skills = useKnownSkills(!alone);
  const bySkill = useMemo<Item[]>(() => {
    if (empty || !skills) return [];
    // By the name alone: descriptions are long, and have any word in them.
    const named = findKept(skills, { words }).filter(({ name }) => matches(name, words));
    return named.slice(0, BY_SKILL).map((skill) => ({ kind: "skill", skill }));
  }, [skills, words, empty]);
  const inside = useMemo<Item[]>(
    () =>
      (found?.hits ?? []).flatMap((hit) => {
        const chat = chats.find(({ id }) => id === hit.chatId);
        // Titles have been looked through right here already.
        return chat && hit.seq !== undefined ? [{ kind: "hit" as const, hit, chat }] : [];
      }),
    [found, chats],
  );
  const commands = useCommands(words, alone).map((command): Item => ({ kind: "command", command }));
  const isThere = useIsThere();
  const bySetting = useMemo<Item[]>(() => {
    if (empty || alone) return [];
    // Projects, skills and subscriptions are found above under their own names.
    const shown = findSettings(words, { isThere: (place) => isThere(place) && !isOwnPage(place.section) }).slice(0, BY_SETTING);
    return shown.map((place) => ({ kind: "setting", place }));
  }, [words, empty, alone, isThere]);
  const offered: Item[] = offer ? [{ kind: "offer", offer }] : [];
  const items = offered.length > 0 ? offered : [...byTitle, ...byProject, ...bySkill, ...commands, ...bySetting, ...inside];

  const take = useCallback(
    (item: Item | undefined, inWindow: boolean) => {
      if (!item) return;
      if (item.kind === "offer") {
        const { atOnce, run } = item.offer;
        if (!atOnce) return onLeave(run);
        run();
        onClose();
        return;
      }
      if (item.kind === "project") {
        navigate(projectAddress(item.project.id), { replace: true });
        return;
      }
      if (item.kind === "skill") {
        navigate(skillAddress(item.skill.id), { replace: true });
        return;
      }
      if (item.kind === "setting") {
        const { section, line } = item.place;
        navigate(settingsAddress(section, line), { replace: true, state: { at: Date.now() } satisfies Arrived });
        return;
      }
      if (item.kind === "command") {
        const { to } = item.command;
        if (typeof to === "string") navigate(to, { replace: true });
        else onLeave(to);
        return;
      }
      const at = item.kind === "hit" ? item.hit.seq : undefined;
      if (inWindow || alone) {
        openChatWindow(item.chat.id, at);
        onClose();
        return;
      }
      // From a found message one comes back to look at the next one. A chat found by its name is where one wanted to be.
      const isHit = item.kind === "hit";
      // Whoever comes back finds the same words, also when the choice was quicker than the address.
      if (isHit) onWords(words);
      navigate(chatAddress(item.chat.id, at), {
        replace: !isHit,
        state: { jump: { words: words.trim(), time: Date.now() }, fromList: isHit || isList(path) },
      });
    },
    [navigate, onClose, onLeave, onWords, alone, words, path],
  );
  const choice = useChoice(items.length, (place, withCommand) => take(items[place], withCommand));

  const first = byTitle.length + byProject.length;
  const second = first + bySkill.length;
  const third = second + commands.length;
  const fourth = third + bySetting.length;
  const nothing = ready && !empty && !tooShort && items.length === 0 && !looking && problem === undefined;
  const option = (item: Item, place: number, children: ReactNode) => (
    <li
      key={place}
      {...choice.option(place)}
      onClick={(event) => take(item, event.metaKey || event.ctrlKey)}
      onAuxClick={(event) => event.button === 1 && take(item, true)}
      className={cn(
        "flex min-h-control cursor-pointer items-center gap-3 rounded-lg px-3 py-2",
        choice.active === place && "bg-hover",
      )}
    >
      {children}
    </li>
  );

  return (
    <>
      <div className="flex shrink-0 items-center gap-1 border-b ps-4 pe-1.5">
        <Search aria-hidden="true" className="size-4.5 shrink-0 text-muted-foreground" />
        <input
          type="search"
          aria-label={text.search.placeholder}
          placeholder={text.search.placeholder}
          value={words}
          onChange={(event) => {
            setWords(event.target.value);
            choice.reset();
          }}
          autoFocus
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          className="h-14 min-w-0 flex-1 appearance-none bg-transparent px-2 text-field outline-none placeholder:truncate"
          {...choice.field}
        />
        <Button variant="ghost" size="compact" onClick={onClose}>
          {text.common.cancel}
        </Button>
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-label={empty ? text.search.recent : text.search.results}
        className="scroller quiet-scrollbar min-h-0 flex-1 p-2 pb-safe-bottom -outline-offset-2 md:pb-2"
      >
        <ul {...choice.list} aria-label={text.search.title}>
          <Group label={text.pasted.group} shown={offered.length > 0}>
            {offered.map((item, place) => option(item, place, <OfferFound item={item} />))}
          </Group>
          <Group label={empty ? text.search.recent : text.search.chats} shown={byTitle.length > 0 && offered.length === 0}>
            {byTitle.map((item, place) => option(item, place, <ChatFound chat={item.chat} words={words} now={now} />))}
          </Group>
          <Group label={text.search.projects} shown={byProject.length > 0 && offered.length === 0}>
            {byProject.map((item, place) =>
              option(item, byTitle.length + place, <ProjectFound item={item} words={words} />),
            )}
          </Group>
          <Group label={text.library.title} shown={bySkill.length > 0 && offered.length === 0}>
            {bySkill.map((item, place) => option(item, first + place, <SkillFound item={item} words={words} />))}
          </Group>
          <Group label={text.search.commands} shown={commands.length > 0 && offered.length === 0}>
            {commands.map((item, place) => option(item, second + place, <CommandFound item={item} words={words} />))}
          </Group>
          <Group label={text.setup.title} shown={bySetting.length > 0 && offered.length === 0}>
            {bySetting.map((item, place) => option(item, third + place, <SettingFound item={item} words={words} />))}
          </Group>
          <Group label={text.search.inside} shown={inside.length > 0 && offered.length === 0} className={cn(looking && "opacity-60")}>
            {inside.map((item, place) => option(item, fourth + place, <HitFound item={item} now={now} />))}
          </Group>
        </ul>
        {found?.more && inside.length > 0 ? (
          <p className="px-3 py-2 text-small text-muted-foreground">{text.search.more}</p>
        ) : null}
        {problem === undefined ? null : (
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-small text-soft-foreground">
            <p role="alert" className="min-w-0 flex-1 basis-popup">
              {text.search.failed(problem)}
            </p>
            <Button size="compact" onClick={again}>
              {text.common.retry}
            </Button>
          </div>
        )}
        {nothing ? (
          <div className="px-3 py-6">
            <p className="font-medium">{text.search.nothing}</p>
            <p className="mt-1 text-small text-muted-foreground">{text.search.nothingText}</p>
            {/* What was begun in a terminal is no chat yet, so the search does not know it */}
            {alone ? null : (
              <Button
                size="compact"
                className="mt-3"
                onClick={() => navigate(sessionsAddress({ words: words.trim() }), { replace: true })}
              >
                <SquareTerminal />
                {text.search.inTerminal}
              </Button>
            )}
          </div>
        ) : null}
        {tooShort ? <p className="px-3 py-2 text-small text-muted-foreground">{text.search.tooShort}</p> : null}
        {ready && empty && items.length === 0 ? (
          <p className="px-3 py-6 text-small text-muted-foreground">{text.search.noChats}</p>
        ) : null}
        <p role="status" className="flex items-center gap-2 px-3 text-small text-muted-foreground">
          {looking ? (
            <span className="flex items-center gap-2 py-2">
              <span className="size-1.5 animate-breathe rounded-full bg-current" />
              {text.search.looking}
            </span>
          ) : empty ? null : (
            <span className="sr-only">{nothing ? text.search.nothing : text.search.found(items.length)}</span>
          )}
        </p>
      </div>
      <Hints />
    </>
  );
}

function OfferFound({ item }: { item: Item }) {
  if (item.kind !== "offer") return null;
  const { icon: Icon, title, about } = item.offer;
  return (
    <>
      <Icon aria-hidden="true" className="size-4.5 shrink-0 self-start text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span>{title}</span>
        {about ? <span className="text-small text-pretty text-muted-foreground">{about}</span> : null}
      </span>
    </>
  );
}

function Group({ label, shown, className, children }: { label: string; shown: boolean; className?: string; children: ReactNode }) {
  if (!shown) return null;
  return (
    <li role="none" className={cn("pb-1 transition-opacity duration-150", className)}>
      <p aria-hidden="true" className="flex h-8 items-center px-3 text-label font-medium tracking-label text-muted-foreground uppercase">
        {label}
      </p>
      <ul role="group" aria-label={label}>
        {children}
      </ul>
    </li>
  );
}

function ChatFound({ chat, words, now }: { chat: Chat; words: string; now: number }) {
  const project = placeName(chat, useEveryProject());
  // The words it was found by are seen, also while somebody is at work there.
  const stands = useStands(chat, "quiet");
  return (
    <>
      <ChatMark chat={chat} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">
          <Marked text={titleOf(chat)} marks={marksOf(titleOf(chat), words)} />
        </span>
        <span className="flex gap-2 text-small text-muted-foreground">
          {project ? <span className={cn("truncate", stands && "max-w-1/3 shrink-0")}>{project}</span> : null}
          {chat.archived ? <span className="shrink-0">{text.search.archived}</span> : null}
          {stands ? (
            <span className="min-w-0 truncate">
              <Marked text={stands} marks={marksOf(stands, words)} />
            </span>
          ) : null}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1">
        {chat.members.map(({ id, provider }) => (
          <ProviderMark key={id} provider={provider} className="size-3.5" />
        ))}
      </span>
      <time dateTime={chat.updatedAt} className="w-14 shrink-0 text-end text-small text-muted-foreground tabular-nums">
        {shortAgo(chat.updatedAt, now)}
      </time>
    </>
  );
}

function ChatMark({ chat }: { chat: Chat }) {
  return <StatusSlot status={useStatus(chat)} {...headsOf(chat)} />;
}

function CommandFound({ item, words }: { item: Item; words: string }) {
  if (item.kind !== "command") return null;
  const { name, keys, to } = item.command;
  const Icon = typeof to === "string" ? CornerDownRight : CommandIcon;
  return (
    <>
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">
        <Marked text={name} marks={marksOf(name, words)} />
      </span>
      {keys ? <Keys>{showCombo(keys)}</Keys> : null}
    </>
  );
}

function SettingFound({ item, words }: { item: Item; words: string }) {
  if (item.kind !== "setting") return null;
  const { place } = item;
  const Icon = icons[place.section];
  const name = place.name(text);
  return (
    <>
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 truncate">
        <Marked text={name} marks={marksOf(name, words)} />
      </span>
      {place.line ? <span className="min-w-0 flex-1 truncate text-small text-muted-foreground">{text.setup.names[place.section]}</span> : null}
    </>
  );
}

function ProjectFound({ item, words }: { item: Item; words: string }) {
  if (item.kind !== "project") return null;
  const { name, path } = item.project;
  return (
    <>
      <Folder className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="shrink-0">
        <Marked text={name} marks={marksOf(name, words)} />
      </span>
      <span className="min-w-0 truncate font-mono text-small text-muted-foreground">{shortPath(path)}</span>
    </>
  );
}

function SkillFound({ item, words }: { item: Item; words: string }) {
  if (item.kind !== "skill") return null;
  const { name, description } = item.skill;
  return (
    <>
      <BookOpen className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="shrink-0">
        <Marked text={name} marks={marksOf(name, words)} />
      </span>
      <span className="min-w-0 truncate text-small text-muted-foreground">{description}</span>
    </>
  );
}

function HitFound({ item, now }: { item: Item; now: number }) {
  if (item.kind !== "hit") return null;
  const { chat, hit } = item;
  const everybody = [...chat.members, ...(chat.former ?? [])];
  const member = everybody.find(({ id }) => id === hit.memberId);
  const who = hit.memberId === undefined ? text.search.you : member ? shortName(member, everybody) : text.chat.gone;
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-center gap-2 text-small text-muted-foreground">
        {member ? <ProviderMark provider={member.provider} className="size-3.5" /> : null}
        <span className="shrink-0 font-medium text-soft-foreground">{who}</span>
        <span className="min-w-0 flex-1 truncate">{titleOf(chat)}</span>
        <time dateTime={hit.at} className="shrink-0 tabular-nums">
          {shortAgo(hit.at, now)}
        </time>
      </span>
      <span className="line-clamp-2 wrap-anywhere">
        <Marked {...withoutSigns(hit.text, hit.marks)} />
      </span>
    </span>
  );
}

/** For those who have come with the keyboard. */
function Hints() {
  const hints = [
    [text.search.keys.enter, text.search.hintOpen],
    [text.search.keys.window(isMac), text.search.hintWindow],
    [text.search.keys.escape, text.search.hintClose],
  ];
  return (
    <p aria-hidden="true" className="flex shrink-0 gap-4 border-t px-5 py-2 text-small text-muted-foreground max-md:hidden pointer-coarse:hidden">
      {hints.map(([key, words]) => (
        <span key={key}>
          <kbd className="font-sans font-medium text-soft-foreground">{key}</kbd> {words}
        </span>
      ))}
    </p>
  );
}
