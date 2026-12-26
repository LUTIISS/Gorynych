import { KeyRound, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { openEntrance, readEntrance } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Entrance } from "@/api/types";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { MoreButton } from "@/components/ui/menu";
import { entranceAsOf, knock, putAway } from "@/entrance/knock";
import { useNow } from "@/lib/hooks";
import { onThisMac } from "@/lib/link";
import { useOverlay } from "@/lib/overlay";
import { clock, day } from "@/lib/time";
import { inApp } from "@/lib/windows";
import { Card } from "@/settings/parts";
import { showNotice } from "@/state/notice";
import { setSettings, useSetting } from "@/state/settings";
import { useStore } from "@/state/store";
import { text } from "@/text";

/** Where the person sits decides how he shows that it is him: a finger in the window of the app, a face and what he knows on a phone. */
export const whereItIs = () => (inApp() ? "window" : onThisMac() ? "browser" : "far");

/** Asked for again whenever the Mac says that something is different. */
export function useEntrance() {
  const asOf = useStore(entranceAsOf, (value) => value);
  const [stands, setStands] = useState<Entrance>();
  const [problem, setProblem] = useState<string>();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let isOver = false;
    readEntrance().then(
      (said) => {
        if (isOver) return;
        setStands(said);
        setProblem(undefined);
      },
      (error) => !isOver && setProblem(problemText(error)),
    );
    return () => {
      isOver = true;
    };
  }, [asOf, tries]);
  return { stands, problem, again: () => setTries(tries + 1) };
}

/** The password and the codes for getting in without the phone, or without the Mac in reach. */
export function EntranceSettings() {
  const words = text.entrance;
  const { stands, problem, again } = useEntrance();
  if (!stands) {
    return problem === undefined ? (
      <SkeletonRows count={1} className="h-16 rounded-xl" />
    ) : (
      <Failure title={words.title} problem={problem} onRetry={again} />
    );
  }
  const where = whereItIs();
  const isSet = stands.setAt !== undefined;
  const below = where === "browser" ? words.inTheWindow : isSet ? words.kept : where === "far" ? words.firstOnTheMac : words.lead;
  return (
    <Card title={words.title} below={below}>
      <SomebodyWaits />
      <Password stands={stands} mayChange={where === "window" || (where === "far" && isSet)} />
      {stands.codes ? <Codes codes={stands.codes} mayChange={where !== "browser"} /> : null}
      {stands.shut ? <Shut mayChange={where !== "browser"} /> : null}
      {stands.restsUntil && !stands.shut ? <Said>{words.rests(clock(stands.restsUntil))}</Said> : null}
    </Card>
  );
}

const Said = ({ children }: { children: ReactNode }) => (
  <p className="px-4 py-3 text-small text-pretty text-warning">{children}</p>
);

interface RowProps {
  name: string;
  value: string;
  children?: ReactNode;
}

function Row({ name, value, children }: RowProps) {
  return (
    <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
      <div className="min-w-0">
        <p>{name}</p>
        <p className="text-small text-pretty text-muted-foreground">{value}</p>
      </div>
      {children ? <div className="flex items-center gap-1">{children}</div> : null}
    </div>
  );
}

function Password({ stands, mayChange }: { stands: Entrance; mayChange: boolean }) {
  const words = text.entrance;
  const overlay = useOverlay();
  const now = useNow();
  if (stands.setAt === undefined) {
    return (
      <Row name={words.password} value={words.notSet}>
        {mayChange ? <Button onClick={() => overlay.open("password")}>{words.set}</Button> : null}
      </Row>
    );
  }
  return (
    <Row name={words.password} value={words.setAt(day(stands.setAt, now))}>
      {mayChange ? (
        <>
          <Button size="compact" aria-label={words.changeLabel} onClick={() => overlay.open("password")}>
            {words.change}
          </Button>
          <MoreButton
            label={words.more}
            groups={[[{ label: words.remove, icon: Trash2, run: () => overlay.open("password-gone"), danger: true }]]}
          />
        </>
      ) : null}
    </Row>
  );
}

function Codes({ codes, mayChange }: { codes: NonNullable<Entrance["codes"]>; mayChange: boolean }) {
  const words = text.entrance;
  const overlay = useOverlay();
  const now = useNow();
  const { left, of, usedAt } = codes;
  const said = [words.codesLeft(left, of), usedAt && words.codeUsed(day(usedAt, now))].filter(Boolean).join(", ");
  return (
    <Row name={words.codes} value={said}>
      {mayChange ? (
        <Button size="compact" onClick={() => overlay.open("codes")}>
          {words.newCodes}
        </Button>
      ) : null}
    </Row>
  );
}

/** Somebody has said "This is not me". It was a mistake, or the password has to be another one. */
function Shut({ mayChange }: { mayChange: boolean }) {
  const words = text.entrance;
  const overlay = useOverlay();
  const open = () => openEntrance().catch((error) => showNotice(problemText(error)));
  return (
    <div className="flex flex-col items-start gap-3 px-4 py-3">
      <p className="text-small text-pretty text-warning">{words.shut}</p>
      <div className="flex flex-wrap gap-2">
        {mayChange ? (
          <Button size="compact" onClick={() => overlay.open("password")}>
            {words.form.changeTitle}
          </Button>
        ) : null}
        <Button size="compact" variant="ghost" onClick={() => void open()}>
          {words.openAgain}
        </Button>
      </div>
    </div>
  );
}

/** The question was put away, and the other screen is still waiting. */
function SomebodyWaits() {
  const waits = useStore(knock, (value) => value);
  const away = useStore(putAway, (value) => value);
  if (!waits || waits.id !== away) return null;
  return (
    <Row name={text.entrance.letIn.title} value={waits.name}>
      <Button size="compact" onClick={() => putAway.set(null)}>
        {text.entrance.letIn.answer}
      </Button>
    </Row>
  );
}

/** Whoever has just opened the way from outside is asked once. "Not now" is an answer for good: the part above stays where it is. */
export function PasswordOffer() {
  const words = text.entrance.offer;
  const overlay = useOverlay();
  const isAnswered = useSetting("passwordOffered", (value) => value === true);
  const { stands } = useEntrance();
  if (isAnswered || whereItIs() !== "window" || !stands || stands.setAt !== undefined) return null;
  const answer = () => void setSettings({ passwordOffered: true });
  return (
    <div className="mt-4 flex gap-3 border-t pt-4">
      <KeyRound aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-col items-start gap-3">
        <div>
          <p className="font-medium">{words.title}</p>
          <p className="text-small text-pretty text-soft-foreground">{words.text}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              answer();
              overlay.open("password");
            }}
          >
            {text.entrance.set}
          </Button>
          <Button variant="ghost" onClick={answer}>
            {words.no}
          </Button>
        </div>
      </div>
    </div>
  );
}
