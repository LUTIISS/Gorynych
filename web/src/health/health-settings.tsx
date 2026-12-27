import { ChevronRight, CircleCheck, CirclePause, Server, TriangleAlert } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Link } from "wouter";
import { endLeft, explainReport, free, readDisk, readHealth, readReport, readTroubles, stopMember } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Disk, Health, Left, Member, Running, Mishap } from "@/api/types";
import { ChatLink } from "@/components/chat-link";
import { CopyButton } from "@/components/copy-button";
import { ProviderMark } from "@/components/provider-mark";
import { Failure } from "@/components/states";
import { Button } from "@/components/ui/button";
import { busy, resting, type Want, wantsOf } from "@/health/health";
import { Explained } from "@/falls/explained";
import { Unfolds } from "@/falls/unfolds";
import { copyWhenKnown } from "@/lib/clipboard";
import { cn } from "@/lib/cn";
import { useNow, useWhileSeen } from "@/lib/hooks";
import { onThisMac } from "@/lib/link";
import { accountName, shortName } from "@/lib/names";
import { useOverlay } from "@/lib/overlay";
import { memoryText, sizeText } from "@/lib/size";
import { clock, moment, span } from "@/lib/time";
import { useOutside } from "@/outside/use-outside";
import { useApp } from "@/settings/app-settings";
import { settingsAddress } from "@/settings/map";
import { Card, Line } from "@/settings/parts";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { setSettings, unlessNo, useSetting } from "@/state/settings";
import { Output } from "@/thread/code-block";
import { text } from "@/text";

const words = text.health;
/** Often enough to see something end, and seldom enough to read. */
const EVERY = 5_000;

/** Sends a wish to the Mac. What comes of it is seen in the next answer. */
function useWish(done: () => void) {
  const [busy, setBusy] = useState(false);
  const wish = async (ask: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await ask();
    } catch (error) {
      showNotice(words.failed(problemText(error)));
    }
    setBusy(false);
    done();
  };
  return [busy, (ask: () => Promise<unknown>) => void wish(ask)] as const;
}

/** How Gorynych itself is: whether all is well, who works, what lies on the disk and what went wrong. */
export function HealthSettings() {
  const [health, setHealth] = useState<Health>();
  const [disk, setDisk] = useState<Disk>();
  const [troubles, setTroubles] = useState<Mishap[]>();
  const [problem, setProblem] = useState<string>();

  const askAll = () => {
    readDisk().then(setDisk, () => {});
    readTroubles().then(setTroubles, () => {});
  };
  const ask = () => {
    readHealth().then(
      (now) => {
        setHealth(now);
        setProblem(undefined);
      },
      (error) => setProblem(problemText(error)),
    );
  };
  useWhileSeen(ask, EVERY);
  // This reads whole folders, and nobody watches it grow.
  useWhileSeen(() => disk || askAll(), EVERY);

  const again = () => {
    ask();
    askAll();
  };
  return (
    <>
      {health ? (
        <>
          <Verdict health={health} disk={disk} onDone={again} />
          <Programs health={health} onDone={again} />
        </>
      ) : problem !== undefined ? (
        <Failure title={text.common.failed} problem={problem} onRetry={ask} />
      ) : (
        <div role="status" aria-label={text.common.loading} className="skeleton h-24 rounded-xl" />
      )}
      {disk ? <Room disk={disk} onDone={again} /> : null}
      {troubles ? <Troubles troubles={troubles} /> : null}
      {health ? <Report /> : null}
      {onThisMac() ? null : <p className="text-small text-muted-foreground">{words.onlyOnTheMac}</p>}
    </>
  );
}

interface PartProps {
  health: Health;
  /** Something was stopped or freed. */
  onDone(): void;
}

function Verdict({ health, disk, onDone }: PartProps & { disk: Disk | undefined }) {
  const now = useNow();
  const { facts, openAtLogin } = useApp();
  const { accounts, chats, room, repeats, copies } = useData((data) => data);
  const outside = useOutside();
  const mayAsk = useSetting("askAtLogin", unlessNo);
  const isAwaited = repeats.length > 0 || (outside !== undefined && !["off", "missing"].includes(outside.step));
  const staysClosed = facts?.window?.atLogin === false && isAwaited && mayAsk;
  const wants = wantsOf({ health, room, accounts, chats, outside, copies, staysClosed });
  const isFine = wants.length === 0;
  const atWork = busy(health.programs).length;
  return (
    <Card>
      <div role="status" className="flex items-start gap-3 px-4 py-3.5">
        {isFine ? (
          <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" />
        ) : (
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warning" />
        )}
        <div className="min-w-0">
          <p className="font-medium">{isFine ? words.fine : words.look}</p>
          <p className="mt-0.5 text-small text-muted-foreground">
            {atWork > 0 ? words.works(atWork) : words.nobody} {words.open(span(now - Date.parse(health.since)))}
          </p>
        </div>
      </div>
      {wants.map((want) => (
        <WantRow key={keyOf(want)} want={want} spare={disk?.spare ?? 0} now={now} onDone={onDone} onLogin={() => openAtLogin(true)} />
      ))}
    </Card>
  );
}

const keyOf = (want: Want) => (want.kind === "silent" ? want.program.memberId : want.kind === "account" ? want.account.id : want.kind);

interface WantRowProps {
  want: Want;
  spare: number;
  now: number;
  onDone(): void;
  onLogin(): void;
}

function WantRow({ want, spare, now, onDone, onLogin }: WantRowProps) {
  const [busy, wish] = useWish(onDone);
  const atHome = onThisMac();
  const who = useWho();
  switch (want.kind) {
    case "room":
      return (
        <Row title={words.room(sizeText(want.left))} hint={words.roomText}>
          {atHome && spare >= WORTH_IT ? (
            <Button size="compact" disabled={busy} onClick={() => wish(() => free("disk"))}>
              {words.freeUp(sizeText(spare))}
            </Button>
          ) : null}
        </Row>
      );
    case "memory":
      return (
        <Row title={words.memory} hint={words.memoryText(want.resting, memoryText(want.size))}>
          {atHome ? (
            <Button size="compact" disabled={busy} onClick={() => wish(() => free("memory"))}>
              {words.freeUp(memoryText(want.size))}
            </Button>
          ) : null}
        </Row>
      );
    case "silent": {
      const { memberId, chatId } = want.program;
      const { name, title } = who(memberId, chatId);
      return (
        <Row title={words.silent(name, span(now - Date.parse(want.since)))} hint={words.silentText} chat={{ id: chatId, title }}>
          {atHome ? (
            <Button size="compact" disabled={busy} aria-label={words.stopOf(name)} onClick={() => wish(() => stopMember(memberId))}>
              {words.stop}
            </Button>
          ) : null}
        </Row>
      );
    }
    case "address":
      return (
        <Row title={words.address} hint={words.addressText}>
          <Button size="compact" asChild>
            <Link href={settingsAddress("devices", "outside")}>{words.toDevices}</Link>
          </Button>
        </Row>
      );
    case "copies":
      return (
        <Row title={words.copies} hint={want.problem}>
          <Button size="compact" asChild>
            <Link href={settingsAddress("copies")}>{words.toCopies}</Link>
          </Button>
        </Row>
      );
    case "account":
      return (
        <Row title={words.account(accountName(want.account))} hint={words.accountText}>
          <Button size="compact" asChild>
            <Link href={settingsAddress("accounts")}>{words.toAccounts}</Link>
          </Button>
        </Row>
      );
    case "login":
      return (
        <Row title={words.login} hint={words.loginText}>
          <div className="flex flex-wrap gap-1.5">
            <Button size="compact" onClick={onLogin}>
              {words.loginYes}
            </Button>
            <Button size="compact" variant="ghost" onClick={() => void setSettings({ askAtLogin: false })}>
              {words.loginNo}
            </Button>
          </div>
        </Row>
      );
  }
}

interface RowProps {
  title: string;
  hint: string;
  chat?: { id: string; title: string };
  children: ReactNode;
}

function Row({ title, hint, chat, children }: RowProps) {
  return (
    <div className="flex items-start gap-x-4 gap-y-2.5 py-3 ps-12 pe-4 text-small max-sm:flex-col">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        {chat ? <ToChat {...chat} /> : null}
        <p className="mt-0.5 text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  );
}

/** The way to a chat, among other words. A finger finds it a little above and below them as well. */
const TO_CHAT = "min-w-0 truncate rounded-sm hover:underline pointer-coarse:-my-3.25 pointer-coarse:py-3.25";

const ToChat = ({ id, title }: { id: string; title: string }) => (
  <ChatLink chatId={id} className={cn(TO_CHAT, "mt-0.5 block w-fit max-w-full text-soft-foreground")}>
    {title}
  </ChatLink>
);

/** The name of somebody and of the chat, as far as they are still there. */
function useWho() {
  const chats = useData((data) => data.chats);
  return (memberId: string, chatId: string): { member?: Member; name: string; title: string } => {
    const chat = chats.find(({ id }) => id === chatId);
    const member = chat?.members.find(({ id }) => id === memberId);
    return { member, name: member && chat ? shortName(member, chat.members) : words.someone, title: chat?.title ?? "" };
  };
}

function Programs({ health, onDone }: PartProps) {
  const now = useNow();
  const left = useData((data) => data.left);
  const [asked, wish] = useWish(onDone);
  const atWork = busy(health.programs);
  const { all, size, until } = resting(health.programs);
  const isEmpty = health.programs.length === 0 && left.length === 0;
  return (
    <Line id="programs" className="flex flex-col gap-2">
      <Card title={words.programs}>
        {isEmpty ? <p className="px-4 py-3 text-small text-muted-foreground">{words.programsNone}</p> : null}
        <ul className="divide-y text-small">
          {atWork.map((program) => (
            <Program key={program.memberId} program={program} />
          ))}
          {left.map((one) => (
            <LeftBehind key={one.id} left={one} onDone={onDone} />
          ))}
          {all.length > 0 ? (
            <li className="flex items-center gap-3 px-4 py-3 max-sm:flex-wrap">
              <CirclePause className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1 max-sm:basis-3/4">
                <p className="tabular-nums">{words.rests(all.length, memoryText(size))}</p>
                <p className="mt-0.5 text-muted-foreground">{words.restsText(span(Date.parse(until!) - now))}</p>
              </div>
              {onThisMac() ? (
                <Button size="compact" disabled={asked} onClick={() => wish(() => free("memory"))} className="max-sm:ms-7">
                  {words.rest}
                </Button>
              ) : null}
            </li>
          ) : null}
        </ul>
      </Card>
      <Details health={health} />
    </Line>
  );
}

function Program({ program: { memberId, chatId, memory, since } }: { program: Running }) {
  const { member, name, title } = useWho()(memberId, chatId);
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      {member ? <ProviderMark provider={member.provider} className="size-4 shrink-0" /> : null}
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 gap-2">
          <span className="shrink-0 font-medium">{name}</span>
          <ChatLink chatId={chatId} className={cn(TO_CHAT, "text-soft-foreground")}>
            {title}
          </ChatLink>
        </p>
        <p className="mt-0.5 text-muted-foreground tabular-nums">
          {member ? `${words.states[member.state]}, ` : null}
          {words.since(clock(since))}
        </p>
      </div>
      <span className="shrink-0 tabular-nums">{memoryText(memory)}</span>
    </li>
  );
}

function LeftBehind({ left: { id, chatId, name, ports = [] }, onDone }: { left: Left; onDone(): void }) {
  const [asked, wish] = useWish(onDone);
  const title = useData((data) => data.chats.find((chat) => chat.id === chatId)?.title);
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Server className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 gap-2">
          <span className="min-w-0 truncate font-medium">{words.leftBehind(name)}</span>
        </p>
        <p className="mt-0.5 flex min-w-0 flex-wrap gap-x-2 text-muted-foreground tabular-nums">
          {title ? (
            <ChatLink chatId={chatId} className={cn(TO_CHAT, "max-w-full")}>
              {title}
            </ChatLink>
          ) : null}
          <span className="shrink-0">{ports.map((port) => `localhost:${port}`).join(", ")}</span>
        </p>
      </div>
      {onThisMac() ? (
        <Button variant="ghost" size="compact" disabled={asked} aria-label={words.stopOf(name)} onClick={() => wish(() => endLeft(id))}>
          {words.stop}
        </Button>
      ) : null}
    </li>
  );
}

/** Numbers for whoever wants them, ours among them. */
function Details({ health: { programs, parts } }: { health: Health }) {
  const who = useWho();
  const rows = [
    ...parts.map(({ what, ...used }) => ({ key: what, name: words.parts[what], ...used })),
    ...programs.map(({ memberId, chatId, memory, processor }) => {
      const { name, title } = who(memberId, chatId);
      return { key: memberId, name: [name, title].filter(Boolean).join(", "), memory, processor };
    }),
  ];
  return (
    <details className="group text-small">
      <summary className="flex min-h-control w-fit list-none items-center gap-1.5 rounded-md text-muted-foreground transition-colors duration-150 hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 transition-transform duration-150 group-open:rotate-90" />
        {words.details}
      </summary>
      <div className="flex flex-col gap-2 pb-1">
        <table className="w-full table-fixed text-start tabular-nums">
          <thead className="text-muted-foreground">
            <tr>
              <th scope="col" className="py-1.5 text-start font-normal">
                {words.who}
              </th>
              <th scope="col" className="w-24 py-1.5 text-end font-normal">
                {words.memoryOf}
              </th>
              <th scope="col" className="w-24 py-1.5 text-end font-normal">
                {words.processor}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, name, memory, processor }) => (
              <tr key={key} className="border-t">
                <td title={name} className="truncate py-1.5">
                  {name}
                </td>
                <td className="py-1.5 text-end">{memoryText(memory)}</td>
                <td className="py-1.5 text-end">{processor === undefined ? "" : text.common.percent(processor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-muted-foreground">{words.processorText}</p>
      </div>
    </details>
  );
}

/** Less than this is not worth a button. */
const WORTH_IT = 50_000_000;

/** How much each takes, against the largest. A colour would mean something here, so all of them have the same. */
function Room({ disk: { left, places, spare }, onDone }: { disk: Disk; onDone(): void }) {
  const [asked, wish] = useWish(onDone);
  const largest = Math.max(1, ...places.map(({ size }) => size));
  return (
    <Line id="disk" className="flex flex-col gap-2">
      <Card title={words.disk}>
        <p className="flex items-baseline justify-between gap-3 px-4 py-3">
          {words.free}
          <span className="tabular-nums">{sizeText(left)}</span>
        </p>
        <ul className="flex flex-col gap-2.5 px-4 py-3.5 text-small">
        {places.map(({ what, size }) => (
          <li key={what}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-soft-foreground">{words.places[what]}</span>
              <span className="tabular-nums">{sizeText(size)}</span>
            </div>
            <span aria-hidden="true" className="mt-1 block h-1.5 overflow-hidden rounded-full bg-track">
              <span className="block h-full min-w-1 rounded-full bg-bar" style={{ width: `${(size / largest) * 100}%` }} />
            </span>
          </li>
        ))}
        </ul>
        {onThisMac() && spare >= WORTH_IT ? (
          <div className="flex items-center gap-x-4 gap-y-2.5 px-4 py-3 text-small max-sm:flex-col max-sm:items-start">
            <p className="min-w-0 flex-1 text-muted-foreground">{words.spare}</p>
            <Button size="compact" disabled={asked} onClick={() => wish(() => free("disk"))}>
              {words.freeUp(sizeText(spare))}
            </Button>
          </div>
        ) : null}
      </Card>
    </Line>
  );
}

/** So many are there at once, the others with a press. */
const FIRST = 5;

function Troubles({ troubles }: { troubles: Mishap[] }) {
  const now = useNow();
  const who = useWho();
  const overlay = useOverlay();
  const [all, setAll] = useState(false);
  const shown = all ? troubles : troubles.slice(0, FIRST);
  return (
    <Line id="failures" className="flex flex-col items-start gap-2 [&>*]:w-full">
      <Card title={words.troubles}>
        {troubles.length === 0 ? <p className="px-4 py-3 text-small text-muted-foreground">{words.troublesNone}</p> : null}
        <ul className="divide-y text-small">
          {shown.map(({ at, times, problem, chatId, memberId }) => {
            const { name, title } = who(memberId ?? "", chatId ?? "");
            return (
              <li key={`${at}${memberId ?? ""}`} className="flex flex-col gap-0.5 px-4 py-2.5">
                <p className="wrap-anywhere">{problem === undefined ? words.ended : `${name}: ${problem}`}</p>
                <p className="flex min-w-0 gap-2 text-muted-foreground tabular-nums">
                  <time dateTime={at} className="shrink-0">
                    {moment(at, now)}
                  </time>
                  {times > 1 ? <span className="shrink-0">{words.times(times)}</span> : null}
                  {chatId && title ? (
                    <ChatLink chatId={chatId} className={TO_CHAT}>
                      {title}
                    </ChatLink>
                  ) : null}
                  {problem === undefined ? (
                    <button type="button" onClick={() => overlay.open("fall", at)} className={TO_CHAT}>
                      {text.falls.why}
                    </button>
                  ) : null}
                </p>
              </li>
            );
          })}
        </ul>
      </Card>
      {shown.length < troubles.length ? (
        <Button variant="ghost" size="compact" onClick={() => setAll(true)} className="w-auto!">
          {words.moreTroubles(troubles.length - shown.length)}
        </Button>
      ) : null}
    </Line>
  );
}

/** The service writes it, the same one as on the page that opens when this one does not (apps/server/src/plain.rs). */
function Report() {
  const written = async () => (await readReport()).report;
  return (
    <Line id="report" className="flex flex-col items-start gap-3 text-small">
      <div className="flex flex-wrap gap-2">
        <CopyButton value={() => copyWhenKnown(written())} label={words.copy} worded />
        <Button asChild variant="ghost">
          <a href="/state">{words.toPlain}</a>
        </Button>
      </div>
      <p className="text-muted-foreground">{words.copyText}</p>
      <Explained ask={explainReport} />
      <Unfolds label={words.read}>
        <WholeReport read={written} />
      </Unfolds>
    </Line>
  );
}

function WholeReport({ read }: { read(): Promise<string> }) {
  const [report, setReport] = useState<string>();
  useEffect(() => void read().then(setReport, (error) => setReport(problemText(error))), []);
  return report === undefined ? null : <Output label={words.read}>{report}</Output>;
}
