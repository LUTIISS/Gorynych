import { Pencil, Play } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { addRepeat, changeRepeat, dropRepeat } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Chat, Repeat, Rule } from "@/api/types";
import { Area } from "@/components/ui/area";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/hooks";
import { shortName } from "@/lib/names";
import { titleOf } from "@/state/chat-actions";
import { change, putRepeat, useData } from "@/state/data";
import { hideNotice, showNotice } from "@/state/notice";
import { useStore } from "@/state/store";
import { LEAST_MINUTES, MOST_MINUTES, nextOf, ruleWords, whenWords, WORKDAYS } from "@/clock/rule";
import { runNow } from "@/clock/run";
import { askToRepeat, type Wish, wish } from "@/clock/wish";
import { type Idea, readIdeas } from "@/profile/brought";
import { useSetting } from "@/state/settings";
import { text } from "@/text";

/** So often most things are repeated. Anything else is typed. */
const CHOICES = [30, 60, 180];
const OWN = "own";
const kinds = ["at", "every"] as const;

interface Form {
  words: string;
  to: string[];
  kind: Rule["kind"];
  /** One of the choices, or `OWN`. */
  often: string;
  minutes: string;
  time: string;
  days: number[];
}

/** What can be said by the clock in a chat, and when. It lives over every page. */
export function RepeatDialog() {
  const asked = useStore(wish, (now) => now);
  // The words stay while the dialog fades away.
  const [kept, setKept] = useState<Wish>();
  useEffect(() => {
    if (asked) setKept(asked);
  }, [asked]);
  const shown = asked ?? kept;
  const chat = useData((data) => data.chats.find(({ id }) => id === shown?.chatId));
  return (
    <Dialog
      open={asked !== null && chat !== undefined}
      onClose={() => wish.set(null)}
      title={text.clock.title}
      description={chat ? titleOf(chat) : undefined}
      roomy
    >
      {shown && chat ? <Writing key={shown.repeat?.id ?? "new"} wish={shown} chat={chat} /> : null}
    </Dialog>
  );
}

function formOf({ repeat, words, to }: Wish, chat: Chat): Form {
  const everybody = chat.members.map(({ id }) => id);
  const rule = repeat?.rule;
  const minutes = rule?.kind === "every" ? rule.minutes : 60;
  const isUsual = CHOICES.includes(minutes);
  return {
    words: repeat?.text ?? words ?? "",
    to: (repeat?.to ?? to ?? everybody).filter((id) => everybody.includes(id)),
    kind: rule?.kind ?? "at",
    often: isUsual ? String(minutes) : OWN,
    minutes: isUsual ? "" : String(minutes),
    time: rule?.kind === "at" ? rule.time : "09:30",
    days: rule?.kind === "at" ? rule.days : WORKDAYS,
  };
}

/** The part of the form that says when. */
function ofRule(rule: Rule): Pick<Form, "kind" | "often" | "minutes" | "time" | "days"> {
  if (rule.kind === "at") return { kind: "at", often: "60", minutes: "", time: rule.time, days: rule.days };
  const isUsual = CHOICES.includes(rule.minutes);
  return { kind: "every", often: isUsual ? String(rule.minutes) : OWN, minutes: isUsual ? "" : String(rule.minutes), time: "09:30", days: WORKDAYS };
}

/** Undefined while the core would not take it. */
function ruleOf({ kind, often, minutes, time, days }: Form): Rule | undefined {
  if (kind === "at") return time && days.length > 0 ? { kind, time, days: days.toSorted((a, b) => a - b) } : undefined;
  const count = Number(often === OWN ? minutes : often);
  return Number.isInteger(count) && count >= LEAST_MINUTES && count <= MOST_MINUTES ? { kind, minutes: count } : undefined;
}

function Writing({ wish: asked, chat }: { wish: Wish; chat: Chat }) {
  const { repeat, onKept } = asked;
  const words = text.clock;
  const now = useNow();
  const [form, setForm] = useState(() => formOf(asked, chat));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const edit = (change: Partial<Form>) => setForm({ ...form, ...change });
  const rule = ruleOf(form);
  const next = rule && nextOf(rule, now);
  const close = () => wish.set(null);

  /** What it is when it is kept, or nothing when the Mac did not take it. */
  const keep = async (): Promise<Repeat | undefined> => {
    if (busy || !rule || next === undefined) return undefined;
    setBusy(true);
    setProblem(undefined);
    const content = { chatId: chat.id, text: form.words.trim(), to: form.to, rule, on: repeat?.on ?? true };
    try {
      const kept = await (repeat ? changeRepeat(repeat.id, content) : addRepeat(content));
      putRepeat(kept);
      onKept?.();
      close();
      return kept;
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
      return undefined;
    }
  };
  /** As it stands here: whoever has just changed the words wants to try those. */
  const run = async () => {
    const isSame = repeat !== undefined && JSON.stringify(formOf(asked, chat)) === JSON.stringify(form);
    if (isSame) close();
    const kept = isSame ? repeat : await keep();
    if (kept) await runNow(kept);
  };
  const isWhole = !busy && next !== undefined && form.to.length > 0 && form.words.trim() !== "";

  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void keep();
      }}
      className="flex flex-col gap-5"
    >
      {repeat ? null : <Already chatId={chat.id} />}
      <Area
        label={words.what}
        rows={3}
        value={form.words}
        onChange={(event) => edit({ words: event.target.value })}
        autoFocus={form.words === ""}
      />
      {repeat ? null : <Ideas written={form.words} onTake={({ text, rule }) => edit({ ...ofRule(rule), words: text })} />}
      {chat.members.length > 1 ? (
        <Choices label={words.whom}>
          {chat.members.map((member) => (
            <Chip
              key={member.id}
              on={form.to.includes(member.id)}
              onToggle={(on) => edit({ to: on ? [...form.to, member.id] : form.to.filter((id) => id !== member.id) })}
            >
              {shortName(member, chat.members)}
            </Chip>
          ))}
        </Choices>
      ) : null}
      <Choices label={words.when}>
        <Segmented
          label={words.when}
          value={form.kind}
          options={kinds.map((value) => ({ value, label: words.kinds[value] }))}
          onChange={(kind) => edit({ kind })}
        />
      </Choices>
      {form.kind === "at" ? (
        <>
          <Field
            label={words.time}
            type="time"
            value={form.time}
            onChange={(event) => edit({ time: event.target.value })}
            // The browser writes it as its own language does, and "09:30 AM" is longer.
            className="w-40"
          />
          <Choices label={words.days} isTight>
            {words.shortDays.map((name, place) => (
              <Chip
                key={name}
                name={words.dayNames[place]!}
                on={form.days.includes(place + 1)}
                onToggle={(on) =>
                  edit({ days: on ? [...form.days, place + 1] : form.days.filter((day) => day !== place + 1) })
                }
              >
                {name}
              </Chip>
            ))}
          </Choices>
        </>
      ) : (
        <>
          <Choices label={words.often}>
            <Segmented
              label={words.often}
              value={form.often}
              options={[
                ...CHOICES.map((minutes) => ({ value: String(minutes), label: words.choices[minutes]! })),
                { value: OWN, label: words.ownChoice },
              ]}
              onChange={(often) => edit({ often })}
            />
          </Choices>
          {form.often === OWN ? (
            <Field
              label={words.minutes}
              hint={words.minutesHint(LEAST_MINUTES)}
              type="number"
              inputMode="numeric"
              min={LEAST_MINUTES}
              max={MOST_MINUTES}
              value={form.minutes}
              onChange={(event) => edit({ minutes: event.target.value })}
              className="w-64"
            />
          ) : null}
        </>
      )}
      <div className="rounded-xl bg-raised px-3.5 py-3">
        <p role="status" className="font-medium">
          {next !== undefined ? words.next(whenWords(next, now)) : form.kind === "at" && form.days.length === 0 ? words.noDays : "…"}
        </p>
        <p className="mt-0.5 text-small text-muted-foreground">{words.awake}</p>
      </div>
      {problem ? (
        <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" disabled={!isWhole}>
            {repeat ? text.common.save : words.begin}
          </Button>
          {repeat ? (
            <Button disabled={!isWhole || chat.archived || chat.deletedAt !== undefined} onClick={() => void run()}>
              <Play />
              {words.now}
            </Button>
          ) : null}
        </div>
        {repeat ? (
          <Button
            variant="ghost"
            className="text-danger"
            onClick={() => {
              close();
              void remove(repeat);
            }}
          >
            {words.remove}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** What the person said by the clock on another Mac. A press fills the form, and never takes the place of their own words. */
function Ideas({ written, onTake }: { written: string; onTake(idea: Idea): void }) {
  const ideas = useSetting("clockIdeas", readIdeas);
  const isFree = !written.trim() || ideas.some((idea) => idea.text === written);
  if (ideas.length === 0 || !isFree) return null;
  return (
    <Choices label={text.profile.ideas}>
      {ideas.slice(0, 6).map((idea) => (
        <button
          key={idea.text}
          type="button"
          onClick={() => onTake(idea)}
          className="flex min-h-control max-w-full flex-col justify-center rounded-xl border px-3 py-1.5 text-start text-small transition-colors duration-150 hover:border-input"
        >
          <span className="max-w-full truncate">{idea.text}</span>
          <span className="text-muted-foreground">{ruleWords(idea.rule)}</span>
        </button>
      ))}
    </Choices>
  );
}

/** Another one can stand beside it, but whoever came to change the old one finds it here. */
function Already({ chatId }: { chatId: string }) {
  const repeats = useData((data) => data.repeats);
  const own = repeats.filter((repeat) => repeat.chatId === chatId);
  if (own.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-small font-medium text-soft-foreground">{text.clock.already}</p>
      <ul className="divide-y rounded-xl border">
        {own.map((repeat) => (
          <li key={repeat.id}>
            <button
              type="button"
              aria-label={text.clock.change(repeat.text)}
              onClick={() => askToRepeat({ chatId, repeat })}
              className="flex min-h-control w-full items-center gap-3 px-3.5 py-2 text-start text-small transition-colors duration-150 hover:bg-hover"
            >
              <span className="min-w-0 flex-1 truncate">{repeat.text}</span>
              <span className="shrink-0 text-muted-foreground">{repeat.on ? ruleWords(repeat.rule) : text.clock.off}</span>
              <Pencil className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function remove(repeat: Repeat) {
  try {
    await dropRepeat(repeat.id);
    change(({ repeats }) => ({ repeats: repeats.filter(({ id }) => id !== repeat.id) }));
    const { id: _gone, next: _next, ...content } = repeat;
    const back = async () => {
      hideNotice();
      putRepeat(await addRepeat(content));
    };
    showNotice(text.clock.removed(repeat.text), {
      label: text.actions.undo,
      run: () => void back().catch((error: unknown) => showNotice(text.clock.failed(problemText(error)))),
    });
  } catch (error) {
    showNotice(text.clock.failed(problemText(error)));
  }
}

/** `isTight`: seven days have to stand in one row on a phone, in either language. */
function Choices({ label, isTight, children }: { label: string; isTight?: boolean; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col items-start gap-1.5">
      <p aria-hidden="true" className="text-small font-medium text-soft-foreground">
        {label}
      </p>
      <div className={cn("flex w-full flex-wrap", isTight ? "gap-1" : "gap-1.5")}>{children}</div>
    </div>
  );
}

interface ChipProps {
  on: boolean;
  onToggle(on: boolean): void;
  /** For those who listen, when what is seen is short. */
  name?: string;
  children: string;
}

function Chip({ on, onToggle, name, children }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onToggle(!on)}
      className={cn(
        "h-control min-w-control rounded-full border text-small font-medium transition-colors duration-150",
        name ? "px-2" : "px-3",
        on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:border-input hover:text-foreground",
      )}
    >
      {children}
      {name ? <span className="sr-only"> {name}</span> : null}
    </button>
  );
}
