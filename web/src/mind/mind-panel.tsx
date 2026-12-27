import { Check, ChevronDown } from "lucide-react";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Mind, Model, Provider } from "@/api/types";
import { ProviderMark } from "@/components/provider-mark";
import { Button } from "@/components/ui/button";
import { menuLine } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { language } from "@/lib/language";
import { useData } from "@/state/data";
import { setUsualMinds, takeUsualEverywhere, useOthers } from "@/state/minds";
import { programNames, text } from "@/text";
import { asEver, asUsual, chatsOf, type Choices, choose, differs, firstOf, hasOwn, isAnew, isElse, NOTHING, type Thinks, usually, wordsOf } from "./mind";
import { toTheScale } from "./mind-button";
import { Scale } from "./scale";
import type { Subject } from "./subject";

export interface MindPanelProps {
  subjects: Subject[];
  /** It counts at once: nothing here is saved. */
  onChoose(minds: Choices): void;
  /** In the settings it is chosen what is usual. Everywhere else it is only for those in this chat, until the person says otherwise. */
  isForAll?: boolean;
}

/** Which model works and how hard it thinks, together: the models from above, and nearest to the hand the scale, because that changes most often. */
export function MindPanel({ subjects, onChoose, isForAll }: MindPanelProps) {
  const [open, setOpen] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Opened before this file has come, the frame around it has the focus.
    const frame = box.current?.closest<HTMLElement>("[role=dialog]");
    if (frame && frame === document.activeElement) toTheScale(frame);
  }, []);
  const [only, ...others] = subjects;
  if (!only) return null;
  const isAlone = others.length === 0;
  const canThink = subjects.some(({ now }) => now.level !== undefined);
  return (
    <div ref={box} className="flex min-h-0 flex-col">
      {subjects.map((subject, place) => (
        // Alone it is no box of its own: where there is little room only the list of the models gives way, and after that all of it can be scrolled.
        <div key={subject.id} className={cn(isAlone ? "contents" : "flex flex-col", place > 0 && "mt-1")}>
          {place > 0 ? <div className={menuLine} /> : null}
          <One
            subject={subject}
            isAlone={isAlone}
            isOpen={isAlone || open === subject.id}
            onOpen={() => setOpen(open === subject.id ? undefined : subject.id)}
            onPress={(press) => onChoose({ [subject.id]: choose(subject, press) })}
          />
        </div>
      ))}
      {canThink ? <p className="px-2.5 pt-1 pb-2 text-pretty text-muted-foreground">{text.mind.costs}</p> : null}
      {/* While nobody knows what there is, there is nothing to say about it either */}
      {subjects.some(({ program }) => program.models.length > 0) ? <Foot subjects={subjects} onChoose={onChoose} isForAll={isForAll} /> : null}
    </div>
  );
}

interface OneProps {
  subject: Subject;
  isAlone: boolean;
  isOpen: boolean;
  onOpen(): void;
  onPress(press: Mind): void;
}

function One({ subject, isAlone, isOpen, onOpen, onPress }: OneProps) {
  const { name, program, now, isAsked } = subject;
  const words = text.mind;
  const levels = now.model?.levels ?? [];
  const list = useId();
  if (program.models.length === 0) {
    return (
      <p role="status" className="px-2.5 py-2 text-muted-foreground">
        {isAlone ? null : `${name}. `}
        {isAsked ? words.asks : words.none}
      </p>
    );
  }
  return (
    <>
      {isAlone ? null : (
        <div className="flex min-h-control items-center gap-2 ps-2.5">
          <ProviderMark provider={program.provider} />
          <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
          <Button
            variant="ghost"
            size="compact"
            aria-label={words.one(name, `${words.model} ${now.name ?? ""}`)}
            aria-expanded={isOpen}
            aria-controls={isOpen ? list : undefined}
            onClick={onOpen}
            className="min-w-0 shrink gap-1.5 px-2.5"
          >
            <span className="truncate">{now.name}</span>
            <ChevronDown className={cn("transition-transform duration-150", isOpen && "rotate-180")} />
          </Button>
        </div>
      )}
      {isOpen ? <Models id={list} subject={subject} isAlone={isAlone} onPress={onPress} /> : null}
      {isAlone ? <div className={menuLine} /> : null}
      {levels.length > 0 ? (
        <>
          {isAlone ? <p className="px-2.5 pt-1.5 text-muted-foreground">{words.effort}</p> : null}
          <div className="px-1.5 pt-1">
            <Scale
              label={isAlone ? words.effort : `${words.effort}: ${name}`}
              levels={levels}
              value={now.level?.id}
              onChange={(effort) => onPress({ effort })}
              isLow={!isAlone}
            />
          </div>
          {isAlone ? <Meaning subject={subject} /> : now.lacks ? <Quiet>{words.lacks(now.lacks.name)}</Quiet> : null}
        </>
      ) : (
        <Quiet>{now.model || !now.name ? words.noLevels : words.gone(now.name)}</Quiet>
      )}
    </>
  );
}

const Quiet = ({ children }: { children: ReactNode }) => <p className="px-2.5 py-1.5 text-pretty text-muted-foreground">{children}</p>;

/** What the chosen step means. In English the program has its own words for it, and in Russian it has none. */
function Meaning({ subject: { now } }: { subject: Subject }) {
  const { level, lacks } = now;
  if (!level) return null;
  const own = text.mind.levels[level.id];
  const meaning = language === "en" ? (level.hint ?? own) : (own ?? level.hint);
  return (
    <p aria-live="polite" className="px-2.5 pt-1.5">
      {meaning ? (/[.!?]$/.test(meaning) ? meaning : `${meaning}.`) : null} {lacks ? text.mind.lacks(lacks.name) : null}
    </p>
  );
}

interface ModelsProps {
  id: string;
  subject: Subject;
  isAlone: boolean;
  onPress(press: Mind): void;
}

/** The program names its new models first, and the older ones are behind one press. */
function Models({ id, subject: { name, program, now }, isAlone, onPress }: ModelsProps) {
  const [isWhole, setWhole] = useState(false);
  const group = useId();
  const first = firstOf(program.models, now.model?.id);
  const shown = isWhole ? program.models : first;
  const hidden = program.models.length - shown.length;
  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={isAlone ? text.mind.model : `${text.mind.model}: ${name}`}
      className={cn("quiet-scrollbar flex flex-col overflow-y-auto overscroll-contain", isAlone ? "min-h-24" : "max-h-56")}
    >
      {shown.map((model) => (
        <ModelRow key={model.id} group={group} model={model} isChosen={model.id === now.model?.id} onChoose={() => onPress({ model: model.id })} />
      ))}
      {hidden > 0 ? (
        <button
          type="button"
          aria-label={text.mind.moreModels(hidden)}
          onClick={({ currentTarget }) => {
            // The button is gone in a moment, and whoever goes on with the keys has to be somewhere.
            currentTarget.parentElement?.querySelector<HTMLInputElement>("input:checked")?.focus({ preventScroll: true });
            setWhole(true);
          }}
          className="flex min-h-row shrink-0 items-center rounded-md px-2.5 text-start text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground"
        >
          {text.mind.more(hidden)}
        </button>
      ) : null}
    </div>
  );
}

function ModelRow({ group, model, isChosen, onChoose }: { group: string; model: Model; isChosen: boolean; onChoose(): void }) {
  return (
    <label
      className={cn(
        "relative flex min-h-row shrink-0 cursor-pointer items-center gap-3 rounded-md px-2.5 transition-colors duration-150 hover:bg-hover",
        "has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring",
      )}
    >
      <input
        type="radio"
        name={group}
        value={model.id}
        checked={isChosen}
        onChange={onChoose}
        className="absolute inset-0 cursor-pointer appearance-none opacity-0"
      />
      <span lang="en" className={cn("max-w-3/5 truncate", isChosen && "font-medium")}>
        {model.name}
      </span>
      <span className="min-w-0 flex-1 truncate text-end text-muted-foreground">{model.hint}</span>
      <Check aria-hidden="true" className={cn("size-4 shrink-0", !isChosen && "invisible")} />
    </label>
  );
}

/** In a sentence, where a line must not end in the middle of a name. */
const inOnePiece = (now: Thinks) => wordsOf(now).replaceAll(" ", "\u00a0");

/** What it costs when another model goes on with a conversation. Nothing where nobody is to do so. */
const priceOf = (programs: Provider[]) => (programs.length > 0 ? text.mind.anew(programs.includes("codex")) : undefined);

/** Where that comes from, and what else it may hold for. */
function Foot({ subjects, onChoose, isForAll }: MindPanelProps) {
  const chats = useData((data) => data.chats);
  /** The person has just said that it is usual, and then the chats that have begun are the next question. */
  const [isMade, setMade] = useState(false);
  // The settings are kept first, and by then the form may have been drawn once more.
  const latest = useRef(onChoose);
  useLayoutEffect(() => {
    latest.current = onChoose;
  });
  const providers = [...new Set(subjects.map(({ program }) => program.provider))];
  const { who, anew } = useOthers(providers, isMade);
  const words = text.mind;
  const [only, ...rest] = subjects;
  if (!only) return null;
  const isAlone = rest.length === 0;
  const asSetUp = isAlone ? words.asProgram(programNames[only.program.provider]) : words.asPrograms;

  if (isForAll) {
    return hasOwn(only.own) ? (
      <Line>
        <Act onClick={() => onChoose({ [only.id]: NOTHING })}>{words.backToProgram(programNames[only.program.provider])}</Act>
      </Line>
    ) : (
      <Line says={[asSetUp]} />
    );
  }

  const owners = subjects.filter(isElse);
  const isAsUsual = ["", wordsOf(only.now)].includes(wordsOf(usually(only)));
  const price = priceOf(subjects.filter((one) => isAnew(one, one.now)).map(({ program }) => program.provider));

  if (owners.length === 0) {
    const others = chatsOf(chats, who.filter(({ id }) => subjects.every((one) => one.id !== id)));
    const isNow = anew.length > 0 ? words.usualForNew : words.usualNow;
    const itself = subjects.some((one) => hasOwn(one.usual)) ? words.usual : asSetUp;
    return (
      <Line says={[isMade ? isNow : isAlone && !isAsUsual ? words.asBefore : itself, isMade ? priceOf(anew) : price]}>
        {others > 0 ? <Act onClick={() => void takeUsualEverywhere(providers).then(() => setMade(false))}>{words.others(others)}</Act> : null}
      </Line>
    );
  }

  const makeUsual = async () => {
    const minds = Object.fromEntries(owners.map((one) => [one.program.provider, asUsual(one, one.now)]));
    if (!(await setUsualMinds(minds))) return;
    // What has just become usual is no choice of anybody here any more, but for a model that their conversation does not have yet.
    latest.current(Object.fromEntries(owners.map((one) => [one.id, choose({ ...one, usual: minds[one.program.provider] ?? NOTHING }, NOTHING)])));
    setMade(true);
  };
  const usual = inOnePiece(usually(only));
  const isChosen = subjects.some(differs);
  const here = isAlone && !isAsUsual ? words.onlyHere(usual) : words.chosenHere;
  const kept = words.keptHere(isAlone ? usual : owners.map((one) => words.one(one.name, inOnePiece(usually(one)))).join(", "));
  return (
    <Line says={[isChosen ? here : kept, price]}>
      {/* Of two of one program it would not be clear whose is meant */}
      {providers.length === subjects.length ? (
        <Act isMain={isChosen} onClick={() => void makeUsual()}>
          {words.forAll}
        </Act>
      ) : null}
      <Act onClick={() => onChoose(Object.fromEntries(owners.map((one) => [one.id, asEver(one)])))}>{words.back}</Act>
    </Line>
  );
}

function Line({ says = [], children }: { says?: (string | undefined)[]; children?: ReactNode }) {
  const whole = says.filter(Boolean).join(" ");
  return (
    <>
      <div className={menuLine} />
      <div className="flex flex-col gap-1.5 px-1 pt-1 pb-1">
        {whole ? (
          <p role="status" className="px-1.5 py-0.5 text-pretty text-muted-foreground">
            {whole}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-1 px-1.5 empty:hidden">{children}</div>
      </div>
    </>
  );
}

function Act({ isMain, onClick, children }: { isMain?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <Button size="compact" variant={isMain ? "secondary" : "ghost"} onClick={onClick} className="px-2.5">
      {children}
    </Button>
  );
}
