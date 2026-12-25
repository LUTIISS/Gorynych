import { Check, X } from "lucide-react";
import { type FormEvent, type KeyboardEvent, type MouseEvent, useId, useState } from "react";
import { type AskAnswer, answerAsk } from "@/api/calls";
import { problemText } from "@/api/request";
import type { ChatEvent, EventBody, Question } from "@/api/types";
import { reasonOf } from "@/bounds/refused";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { ariaCombo, type Combo, showCombo } from "@/lib/keys";
import { toolName } from "@/lib/names";
import { byKeyboard } from "@/lib/opener";
import { answered } from "@/state/reading";
import { whatOf } from "@/thread/actions";
import { Output } from "@/thread/code-block";
import { Markdown } from "@/thread/markdown";
import { usePeople } from "@/thread/people";
import type { AskDone } from "@/thread/rounds";
import { text } from "@/text";

type AskEvent = ChatEvent & { body: Extract<EventBody, { kind: "ask" }> };

const YES: Combo = "mod+Enter";

/** A member cannot go on without the person. Once answered, the card becomes a quiet line in the same place. */
export function AskCard({ event, done }: { event: AskEvent; done?: AskDone }) {
  return done ? <Answered event={event} done={done} /> : <OpenAsk event={event} />;
}

/**
 * A field of the card keeps the focus while a button of it is pressed. Otherwise the field for messages, which has made
 * room for it above the keyboard, would come back and push the button from under the finger.
 */
function keepWriting(event: MouseEvent<HTMLElement>) {
  const { target, currentTarget } = event;
  const isWriting = document.activeElement instanceof HTMLInputElement && currentTarget.contains(document.activeElement);
  if (isWriting && target instanceof Element && target.closest("button")) event.preventDefault();
}

/** Enter alone is pressed too easily for a yes. The button does it, or does nothing while the answer is not complete. */
function sayYes(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return;
  event.preventDefault();
  event.currentTarget.querySelector<HTMLButtonElement>("[data-yes]")?.click();
}

/**
 * They are there as long as they lead there, over the corner of the button: whatever comes and goes in the line of the buttons would
 * push the others from under the hand.
 */
function YesKeys() {
  return (
    <kbd
      aria-hidden="true"
      className={cn(
        "absolute -end-2 -top-2.5 hidden rounded-md border bg-card px-1 py-px font-sans text-label font-normal text-soft-foreground",
        "group-focus-visible/ask:block group-has-[:focus-visible]/ask:block pointer-coarse:hidden",
      )}
    >
      {showCombo(YES)}
    </kbd>
  );
}

function OpenAsk({ event }: { event: AskEvent }) {
  const { name } = usePeople();
  const { body, memberId = "" } = event;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const id = useId();

  const send = async (answer: AskAnswer) => {
    const byKeys = byKeyboard();
    setBusy(true);
    setProblem(undefined);
    try {
      // The card goes away when the stream brings the answer back, so every device shows the same.
      await answerAsk(body.id, answer);
      answered.set({ id: body.id, byKeys });
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  const questions = body.questions ?? [];
  const reason = reasonOf(body.beyond ?? []);
  const asks = questions.length > 0 ? text.ask.question(name(memberId)) : text.ask.permission(name(memberId));
  return (
    <section
      aria-labelledby={id}
      data-open-ask={memberId}
      data-ask={body.id}
      onMouseDown={keepWriting}
      onKeyDown={sayYes}
      tabIndex={-1}
      className="group/ask @container flex flex-col gap-3 rounded-lg border border-warning-mark bg-background p-3.5"
    >
      <h3 id={id} className="flex flex-col gap-0.5">
        <span className="text-small font-medium text-warning">{asks}</span>
        {questions.length > 0 ? null : <What {...body} />}
      </h3>
      {reason ? <p className="-mt-2 text-small text-muted-foreground">{reason}</p> : null}
      {questions.length > 0 ? (
        <Questions questions={questions} busy={busy} onAnswer={send} />
      ) : (
        <Permission {...body} busy={busy} onAnswer={send} />
      )}
      {problem ? (
        <p role="alert" className="text-small text-danger">
          {text.ask.failed(problem)}
        </p>
      ) : null}
    </section>
  );
}

interface Subject {
  tool: string;
  title: string;
  detail: string;
  /** Under this name it can be allowed for good. */
  always?: string;
}

/** The core cuts long titles and puts "…" at the end. */
const oneLine = (words: string) => words.replace(/…$/, "").split(/\s+/).join(" ").trim();

/** The kind of action, and what it is about unless the whole of it stands right below. */
function What({ tool, title, detail }: Subject) {
  const repeats = !title || title === tool || oneLine(detail).startsWith(oneLine(title));
  return (
    <span className="font-semibold wrap-anywhere">
      {repeats ? tool : <span className="font-normal text-muted-foreground">{tool} </span>}
      {repeats ? null : title}
    </span>
  );
}

/** How the core calls the ask of an agent that has finished planning, in either language. Its detail is a text, not a command. */
const PLANS = ["План", "Plan"];

interface AnswerProps {
  busy: boolean;
  onAnswer(answer: AskAnswer): void;
}

function Permission({ tool, title, detail, always, busy, onAnswer }: AnswerProps & Subject) {
  const [note, setNote] = useState<string>();
  const answer = (allow: boolean) => onAnswer({ allow, note: note?.trim() || undefined });
  return (
    <>
      {detail && PLANS.includes(tool) ? <Markdown source={detail} /> : null}
      {detail && !PLANS.includes(tool) ? <Output label={whatOf({ tool, title })}>{detail}</Output> : null}
      {note === undefined ? null : (
        <Field
          label={text.ask.note}
          placeholder={text.ask.notePlaceholder}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          autoFocus
        />
      )}
      <div className="flex flex-wrap gap-2">
        {/* In a narrow card the two answers share the whole width, and the rest goes below them */}
        <Button
          variant="primary"
          data-yes
          disabled={busy}
          onClick={() => answer(true)}
          aria-keyshortcuts={ariaCombo(YES)}
          className="relative @max-md:flex-1"
        >
          {text.ask.allow}
          <YesKeys />
        </Button>
        <Button disabled={busy} onClick={() => answer(false)} className="@max-md:flex-1">
          {text.ask.deny}
        </Button>
        {note === undefined ? (
          <Button
            variant="ghost"
            size="compact"
            disabled={busy}
            onClick={() => setNote("")}
            className="@max-md:w-full"
          >
            {text.ask.addNote}
          </Button>
        ) : null}
      </div>
      {/* Whoever explains something means this time only */}
      {always && note === undefined ? (
        <ForGood name={toolName(always)} busy={busy} onAllow={() => onAnswer({ allow: true, always: true })} />
      ) : null}
    </>
  );
}

/** Below everything else and with its consequence in words, so that a hand in a hurry does not hit it. */
function ForGood({ name, busy, onAllow }: { name: string; busy: boolean; onAllow(): void }) {
  const about = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2.5 text-small">
      <p id={about} className="min-w-0 flex-1 basis-popup text-muted-foreground wrap-anywhere">
        {text.ask.foreverText(name)}
      </p>
      <Button
        variant="ghost"
        size="compact"
        disabled={busy}
        aria-describedby={about}
        onClick={onAllow}
        className="@max-md:w-full"
      >
        {text.ask.forever}
      </Button>
    </div>
  );
}

interface Draft {
  picked: string[];
  own: string;
}

const emptyDraft: Draft = { picked: [], own: "" };

function Questions({ questions, busy, onAnswer }: AnswerProps & { questions: Question[] }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const draftOf = (question: Question) => drafts[question.id] ?? emptyDraft;
  const edit = (question: Question, change: Partial<Draft>) =>
    setDrafts({ ...drafts, [question.id]: { ...draftOf(question), ...change } });

  // One question with one possible answer: the button is the answer, there is nothing left to confirm.
  const immediate = questions.length === 1 && !questions[0]!.many;

  const pick = (question: Question, label: string) => {
    if (immediate) {
      onAnswer({ allow: true, answers: { [question.id]: [label] } });
      return;
    }
    const { picked } = draftOf(question);
    const without = picked.filter((other) => other !== label);
    if (question.many) edit(question, { picked: without.length < picked.length ? without : [...picked, label] });
    else edit(question, { picked: [label], own: "" });
  };

  const answers = Object.fromEntries(
    questions.map((question) => {
      const { picked, own } = draftOf(question);
      const words = own.trim();
      if (!words) return [question.id, picked];
      return [question.id, question.many ? [...picked, words] : [words]];
    }),
  );
  const complete = questions.every(({ id }) => answers[id]!.length > 0);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (complete && !busy) onAnswer({ allow: true, answers });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      {questions.map((question) => {
        const { picked, own } = draftOf(question);
        return (
          <fieldset key={question.id} disabled={busy} className="flex min-w-0 flex-col gap-2">
            <legend className="mb-2 font-semibold wrap-anywhere">
              {question.question}
              {question.many ? (
                <span className="block text-small font-normal text-muted-foreground">{text.ask.many}</span>
              ) : null}
            </legend>
            {question.options.map((option) => (
              <OptionButton
                key={option.label}
                {...option}
                pressed={immediate ? undefined : picked.includes(option.label)}
                onClick={() => pick(question, option.label)}
              />
            ))}
            <input
              aria-label={text.ask.own}
              placeholder={question.options.length > 0 ? text.ask.ownPlaceholder : text.ask.own}
              value={own}
              onChange={(event) =>
                edit(question, question.many ? { own: event.target.value } : { own: event.target.value, picked: [] })
              }
              enterKeyHint="send"
              className="h-control w-full min-w-0 rounded-lg border border-input bg-background px-3 text-field"
            />
          </fieldset>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" data-yes disabled={busy || !complete} aria-keyshortcuts={ariaCombo(YES)} className="relative">
          {text.ask.answer}
          <YesKeys />
        </Button>
        <Button variant="ghost" size="compact" disabled={busy} onClick={() => onAnswer({ allow: false })}>
          {text.ask.skip}
        </Button>
      </div>
    </form>
  );
}

interface OptionButtonProps {
  label: string;
  description?: string;
  /** Undefined when a press is the answer itself and there is nothing to mark. */
  pressed?: boolean;
  onClick(): void;
}

function OptionButton({ label, description, pressed, onClick }: OptionButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "flex min-h-control w-full min-w-0 items-start gap-2.5 rounded-lg border bg-raised px-3 py-2 text-start text-small",
        "transition-colors duration-150 hover:not-disabled:border-input disabled:opacity-50",
        pressed && "border-primary bg-primary-tint hover:not-disabled:border-primary",
      )}
    >
      {pressed === undefined ? null : (
        <span
          className={cn(
            "mt-px flex size-4 shrink-0 items-center justify-center rounded-sm border border-input",
            pressed && "border-primary bg-primary text-primary-foreground",
          )}
        >
          {pressed ? <Check className="size-3" strokeWidth={3} /> : null}
        </span>
      )}
      <span className="min-w-0 wrap-anywhere">
        <span className="font-medium">{label}</span>
        {description ? <span className="mt-0.5 block text-muted-foreground">{description}</span> : null}
      </span>
    </button>
  );
}

function Answered({ event: { body }, done }: { event: AskEvent; done: AskDone }) {
  const questions = body.questions ?? [];
  if (done.withdrawn || !done.allowed || questions.length === 0) {
    const title = questions[0]?.question ?? whatOf(body);
    const refused = questions.length > 0 ? text.ask.skipped : text.ask.denied;
    const words = done.withdrawn ? text.ask.withdrawn : done.allowed ? text.tools.allowed : refused;
    const Icon = done.allowed && !done.withdrawn ? Check : X;
    return (
      <p className="flex items-start gap-2 text-small text-muted-foreground">
        <Icon className="mt-px size-4 shrink-0" />
        <span className="min-w-0 wrap-anywhere">{words(title)}</span>
      </p>
    );
  }
  return (
    <dl className="flex flex-col gap-2 border-s-2 border-input ps-3 text-small">
      {questions.map(({ id, question }) => (
        <div key={id}>
          <dt className="text-muted-foreground wrap-anywhere">{question}</dt>
          <dd className="font-medium wrap-anywhere">{done.answers?.[id]?.join(", ") || text.ask.noAnswer}</dd>
        </div>
      ))}
    </dl>
  );
}
