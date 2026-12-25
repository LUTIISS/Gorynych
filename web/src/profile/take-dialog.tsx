import { ChevronDown, FileDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { lookIntoProfile, takeProfile } from "@/api/calls";
import { problemText } from "@/api/request";
import type { ProfileInside, ProfileItem } from "@/api/types";
import { SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Tick } from "@/components/ui/tick";
import { saidTime } from "@/copies/when";
import { cn } from "@/lib/cn";
import { TOUCH, useMedia, useNow } from "@/lib/hooks";
import { asked, type Choice, firstChoice, howMuch, keyOf, NEVER, sorted, toggled } from "@/profile/choice";
import { brought } from "@/profile/file";
import { hasChanged, sayTaken } from "@/profile/profile";
import { aboutOf, button, hasUnseen, nameOf, readable } from "@/profile/words";
import { useStore } from "@/state/store";
import { text } from "@/text";

const words = text.profile;

/** Says first what a file would bring, and takes nothing that the person has not seen. */
export function ProfileTakeDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  return (
    <Dialog open={open} onClose={onClose} title={words.takeTitle} description={words.takeText} roomy>
      <Content onClose={onClose} />
    </Dialog>
  );
}

function Content({ onClose }: { onClose(): void }) {
  const file = useStore(brought, (now) => now);
  const [isLooking, setLooking] = useState(false);
  const [inside, setInside] = useState<ProfileInside>();
  const [problem, setProblem] = useState<string>();

  // One that was let go over the window is here already. It is forgotten with the dialog.
  useEffect(() => {
    if (!file) return;
    let isWanted = true;
    setLooking(true);
    setInside(undefined);
    setProblem(undefined);
    lookIntoProfile(file)
      .then(
        (found) => isWanted && setInside(found),
        (error: unknown) => isWanted && setProblem(problemText(error)),
      )
      .finally(() => isWanted && setLooking(false));
    return () => {
      isWanted = false;
    };
  }, [file]);
  useEffect(() => () => brought.set(null), []);

  if (isLooking) return <SkeletonRows count={4} className="h-12" />;
  if (!inside) return <Choose problem={problem} />;
  return <Choosing key={inside.id} inside={inside} onClose={onClose} />;
}

function Choose({ problem }: { problem: string | undefined }) {
  const field = useRef<HTMLInputElement>(null);
  const isTouch = useMedia(TOUCH);
  return (
    <div className="flex flex-col items-start gap-3">
      {problem ? (
        <p role="alert" className="w-full rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {problem}
        </p>
      ) : null}
      <input
        ref={field}
        type="file"
        hidden
        // iOS does not know the ending, and would let nobody choose the file.
        accept={isTouch ? undefined : ".gorynych"}
        onChange={({ target }) => {
          const [file] = target.files ?? [];
          if (file) brought.set(file);
          target.value = "";
        }}
      />
      <Button variant="primary" onClick={() => field.current?.click()}>
        <FileDown />
        {problem ? words.chooseAnother : words.chooseFile}
      </Button>
      {isTouch ? null : <p className="text-small text-muted-foreground">{words.orDrop}</p>}
    </div>
  );
}

function Choosing({ inside, onClose }: { inside: ProfileInside; onClose(): void }) {
  const now = useNow();
  const [choice, setChoice] = useState<Choice>(() => firstChoice(inside));
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const { groups, careful, same } = sorted(inside);
  const change = (items: readonly ProfileItem[], on: boolean) => setChoice(toggled(choice, items, on));

  const take = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const taken = await takeProfile(inside.id, asked(choice, inside));
      onClose();
      hasChanged();
      sayTaken(taken);
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <p className="text-small text-muted-foreground">{words.madeAt(saidTime(inside.at, now), inside.own)}</p>
      {groups.length > 0 ? (
        <ul aria-label={words.comes} className="divide-y rounded-xl border">
          {groups.map(({ part, items }) => (
            <Group key={part} name={words.parts[part]} items={items} choice={choice} onChange={change} />
          ))}
        </ul>
      ) : null}
      {careful.length > 0 ? (
        <fieldset className="min-w-0">
          <legend className="font-medium">{words.careful}</legend>
          <p className="mt-0.5 mb-2.5 text-small text-muted-foreground">{words.carefulText}</p>
          <ul className="divide-y rounded-xl border">
            {careful.map((item) => (
              <Item key={keyOf(item)} item={item} on={choice.has(keyOf(item))} onChange={(on) => change([item], on)} kind={words.one[item.part] ?? words.parts[item.part]} />
            ))}
          </ul>
        </fieldset>
      ) : null}
      {same > 0 ? <p className="text-small text-muted-foreground">{words.same(same, groups.length + careful.length === 0)}</p> : null}
      {problem ? (
        <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-small text-danger">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button variant="primary" disabled={isBusy || choice.size === 0} onClick={() => void take()} className="max-w-full max-sm:w-full">
          <span className="truncate">{button(choice, inside)}</span>
        </Button>
        <p className="text-small text-muted-foreground">{words.canGoBack}</p>
      </div>
    </div>
  );
}

interface GroupProps {
  name: string;
  items: ProfileItem[];
  choice: Choice;
  onChange(items: readonly ProfileItem[], on: boolean): void;
}

/** One part in a line. Whoever wants to know more opens it. */
function Group({ name, items, choice, onChange }: GroupProps) {
  const [isOpen, setOpen] = useState(false);
  const id = useId();
  const much = howMuch(choice, items);
  const differ = items.filter(({ how }) => how === "differs").length;
  // What is never to be offered is no phrase that comes.
  const fresh = items.filter(({ how, id }) => how === "new" && id !== NEVER).length;
  return (
    <li>
      <div className="flex min-h-12 items-center gap-3 ps-3.5">
        <Tick on={much !== "none"} label={name} onChange={(on) => onChange(items, on)} />
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={id}
          onClick={() => setOpen(!isOpen)}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-r-xl pe-3.5 text-start"
        >
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <span className="shrink-0 text-small text-muted-foreground">{words.howMany(fresh, differ)}</span>
          <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-150", isOpen && "rotate-180")} />
        </button>
      </div>
      {isOpen ? (
        <ul id={id} aria-label={name} className="border-t bg-raised/40 ps-7">
          {items.map((item) => (
            <Item key={keyOf(item)} item={item} on={choice.has(keyOf(item))} onChange={(on) => onChange([item], on)} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function Item({ item, on, onChange, kind }: { item: ProfileItem; on: boolean; onChange(on: boolean): void; kind?: string }) {
  const [isRead, setRead] = useState(false);
  const [name, about, whole] = [nameOf(item), aboutOf(item), readable(item)];
  const files = item.part === "skills" ? (item.there as { files: string[] }).files : [];
  return (
    <li className="px-3.5 py-2.5">
      <div className="flex items-start gap-3">
        <span className="flex h-6 items-center">
          <Tick on={on} label={kind ? `${kind}: ${name}` : name} onChange={onChange} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="wrap-anywhere">
            {kind ? <span className="text-small text-muted-foreground">{kind} </span> : null}
            {name}
          </p>
          {about ? <p className="line-clamp-3 text-small text-muted-foreground wrap-anywhere">{about}</p> : null}
        </div>
        {whole ? (
          <Button variant="ghost" size="compact" aria-expanded={isRead} onClick={() => setRead(!isRead)} className="-my-1 -me-1.5">
            {isRead ? words.fold : words.read}
          </Button>
        ) : null}
      </div>
      {/* On a phone it takes the whole width: this has to be read before one says yes. */}
      <div className="sm:ps-7">
        {hasUnseen(item) ? <p className="mt-1.5 rounded-lg bg-warning-tint px-2.5 py-1.5 text-small text-warning">{words.unseen}</p> : null}
        {isRead ? (
          <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border bg-code px-3 py-2">
            {/* Of somebody else, so it is shown as it is written and as nothing more */}
            <pre className="font-mono text-code whitespace-pre-wrap wrap-anywhere">{whole}</pre>
          </div>
        ) : null}
        {isRead && files.length > 1 ? <p className="mt-1.5 text-small text-muted-foreground wrap-anywhere">{words.files(files)}</p> : null}
      </div>
    </li>
  );
}
