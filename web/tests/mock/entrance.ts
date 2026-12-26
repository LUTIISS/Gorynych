import { randomUUID } from "node:crypto";
import type { Device, Entrance, Knock, WhyNot } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

const MINUTE = 60_000;
const LETTERS = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

const draw = (many: number) => Array.from({ length: many }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join("");
const inGroups = (code: string) => code.match(code.length === 10 ? /.{5}/g : /.{4}/g)!.join(" ");
const read = (typed: string) => typed.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
const iso = (at: number) => new Date(at).toISOString();

interface Guest {
  id: string;
  name: string;
  since: number;
  ends: number;
  byCode: boolean;
  /** Who has let him in. */
  by?: string;
}

type Waiting = Knock & { ticket: string; number: number; state: "waits" | "yes" | WhyNot; tell: Set<() => void>; code?: string };

interface Asked {
  password?: string | null;
  new?: string | null;
  old?: string;
  code?: string;
  letters?: string;
  ticket?: string;
  guest?: boolean;
  id?: string;
  number?: number;
}

/** What a stranger gets. A cookie makes a guest of him. */
export interface Given {
  body: object;
  cookie?: string;
}

/** Getting in without the phone, decided as in apps/server/src/entrance.rs, with its words and its codes of errors. */
export class EntranceOfTheMac {
  password: string | undefined;
  setAt: string | undefined;
  codes: { code: string; used?: string }[] = [];
  madeAt = "";
  shut = false;
  /** What the person does when macOS asks for a finger. */
  finger = true;
  /** How long a question is held open before the page has to ask again. */
  listens = 20_000;
  readonly guests = new Map<string, Guest>();
  waits: Waiting | undefined;
  letters: { letters: string; code: string; guest: boolean; until: number } | undefined;
  private failures = 0;
  private until = 0;
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  /** As if somebody had set it a while ago. Gives the codes. */
  set(password: string, at = Date.now()): string[] {
    [this.password, this.setAt] = [password, iso(at)];
    return this.makeCodes(at);
  }

  private makeCodes(at = Date.now()): string[] {
    this.codes = Array.from({ length: 8 }, () => ({ code: draw(16) }));
    this.madeAt = iso(at);
    return this.codes.map(({ code }) => inGroups(code));
  }

  /** Letters beside a link that was just made. From afar they bring an hour, and on the Mac somebody who stays. */
  lettersFor(code: string, guest: boolean) {
    const letters = draw(10);
    this.letters = { letters, code, guest, until: Date.now() + 3 * MINUTE };
    return { letters: inGroups(letters), lettersUntil: iso(this.letters.until), guest };
  }

  guestOf(token: string | undefined): Guest | undefined {
    const guest = token === undefined ? undefined : this.guests.get(token);
    return guest && guest.ends > Date.now() ? guest : undefined;
  }

  asDevices(): Device[] {
    const all = [...this.guests.values()].filter(({ ends }) => ends > Date.now());
    return all.map(({ id, name, since, ends, by }) => ({ id, name, createdAt: iso(since), seenAt: iso(Date.now()), current: false, endsAt: iso(ends), by }));
  }

  /** Lost, or sent away. Whom it has let in for an hour goes with it. */
  putOut(id: string): boolean {
    const gone = [...this.guests].filter(([, guest]) => guest.id === id || guest.by === id);
    gone.forEach(([token]) => this.guests.delete(token));
    return gone.some(([, guest]) => guest.id === id);
  }

  /** What every page of the person is told. */
  told(): Knock | null {
    if (this.waits?.state !== "waits") return null;
    const { id, name, guest, choices, endsAt, again } = this.waits;
    return { id, name, guest, choices, endsAt, again };
  }

  private no(): Refusal {
    this.failures += 1;
    if (this.failures >= 5) [this.failures, this.until] = [0, Date.now() + 15 * MINUTE];
    this.core.push({ type: "entrance" });
    return this.refusal();
  }

  private refusal(): Refusal {
    const refusal = new Refusal(word("Не подошло", "That was not right"), 403, "no_entry");
    if (this.until > Date.now()) refusal.wait = Math.ceil((this.until - Date.now()) / 1000);
    return refusal;
  }

  /** Somebody at the outer door whom nobody knows. */
  async stranger(path: string, body: Asked, browser: string): Promise<Given> {
    if (path === "/api/entrance/wait") return this.wait(body.ticket ?? "");
    if (path === "/api/entrance/letters") {
      const { letters } = this;
      if (!letters || letters.until < Date.now() || letters.letters !== read(body.letters ?? "") || !this.core.codes.has(letters.code)) throw this.refusal();
      this.letters = undefined;
      const guest = letters.guest || body.guest === true;
      if (guest) this.core.codes.delete(letters.code);
      return this.letIn(browser, guest, false, letters.code);
    }
    const typed = read(body.code ?? "");
    const code = this.codes.find((one) => one.code === typed && !one.used);
    if (this.until > Date.now() && !code) throw this.refusal();
    if (!this.password || body.password !== this.password || (typed !== "" && !code) || (typed === "" && this.shut)) throw this.no();
    if (code) {
      code.used = iso(Date.now());
      this.core.push({ type: "entrance" });
      return this.letIn(browser, body.guest === true, true);
    }
    return { body: { asks: this.knock(browser, body.guest === true) } };
  }

  /** Somebody has said the right password. `number` for a test that wants to know it before. */
  knock(name: string, guest: boolean, number = 47) {
    const again = this.waits?.state === "waits";
    if (again) this.end("replaced");
    const endsAt = iso(Date.now() + 3 * MINUTE);
    this.waits = { id: randomUUID(), ticket: randomUUID(), name, guest, number, choices: [12, 47, 83], endsAt, again, state: "waits", tell: new Set() };
    this.core.push({ type: "knock", knock: this.told() });
    return { ticket: this.waits.ticket, number, endsAt };
  }

  /** Nobody asks about it any more. */
  end(state: Waiting["state"]) {
    if (!this.waits || this.waits.state !== "waits") return;
    this.waits.state = state;
    for (const tell of this.waits.tell) tell();
    this.core.push({ type: "knock", knock: null });
  }

  private readonly before = new Map<string, Waiting>();

  private async wait(ticket: string): Promise<Given> {
    if (this.waits) this.before.set(this.waits.ticket, this.waits);
    const waiting = this.before.get(ticket);
    if (!waiting) throw this.refusal();
    if (waiting.state === "waits") {
      await new Promise<void>((resolve) => {
        waiting.tell.add(resolve);
        setTimeout(resolve, this.listens);
      });
    }
    if (waiting.state !== "yes") return { body: { state: waiting.state } };
    waiting.code ??= randomUUID().replaceAll("-", "");
    return this.letIn(waiting.name, waiting.guest, false, waiting.code);
  }

  private letIn(name: string, guest: boolean, byCode: boolean, code = randomUUID().replaceAll("-", "")): Given {
    if (!guest) {
      this.core.codes.add(code);
      return { body: { code } };
    }
    const [token, now] = [`guest-${randomUUID()}`, Date.now()];
    this.guests.set(token, { id: randomUUID(), name, since: now, ends: now + 60 * MINUTE, byCode });
    this.core.push({ type: "devices" });
    return { body: {}, cookie: token };
  }

  /** For somebody who is let in, and no guest. */
  answer(request: string, body: Asked, outside: boolean): object | undefined {
    switch (request) {
      case "GET /api/entrance":
        return this.stands();
      case "POST /api/entrance/password":
        return this.change(body, outside);
      case "POST /api/entrance/codes":
        if (!this.password) throw new Refusal(word("Сначала задай пароль: код действует только с ним", "Set a password first: a code only works with it"), 422, "no_password");
        this.prove(body, outside);
        this.core.push({ type: "entrance" });
        return { codes: this.makeCodes() };
      case "POST /api/entrance/answer":
      case "POST /api/entrance/refuse": {
        if (this.told()?.id !== body.id) throw new Refusal(word("На этот вопрос уже ответили, или время вышло", "Somebody has answered that question already, or its time is over"), 410, "over");
        const isIn = body.number === this.waits!.number;
        this.shut ||= body.number === undefined;
        this.end(body.number === undefined ? "not_me" : isIn ? "yes" : "wrong_number");
        this.core.push({ type: "entrance" });
        return body.number === undefined ? {} : { in: isIn };
      }
      case "POST /api/entrance/open":
        [this.shut, this.until, this.failures] = [false, 0, 0];
        this.core.push({ type: "entrance" });
        return {};
      default:
        return undefined;
    }
  }

  private stands(): Entrance {
    if (!this.password) return { shut: false };
    const used = this.codes.flatMap((one) => one.used ?? []).toSorted().at(-1);
    const codes = { left: this.codes.filter((one) => !one.used).length, of: 8, madeAt: this.madeAt, ...(used && { usedAt: used }) };
    return { setAt: this.setAt, codes, shut: this.shut, ...(this.until > Date.now() && { restsUntil: iso(this.until) }) };
  }

  private change(body: Asked, outside: boolean): object {
    const { new: password } = body;
    if (password && password.length < 10) throw new Refusal(word("Нужно хотя бы десять знаков", "It needs at least ten characters"), 422, "too_easy");
    if (password === "qwertyuiop") throw new Refusal(word("Этот пароль есть в списках украденных. Возьми другой", "This password is on the lists of stolen ones. Take another"), 422, "too_easy");
    this.prove(body, outside);
    const isFirst = this.password === undefined;
    [this.password, this.setAt, this.shut] = [password ?? undefined, iso(Date.now()), false];
    if (!password) this.codes = [];
    this.core.push({ type: "entrance" });
    return isFirst && password ? { codes: this.makeCodes() } : {};
  }

  private prove(body: Asked, outside: boolean) {
    if (!outside) {
      if (this.finger) return;
      throw new Refusal(word("Mac не узнал тебя, поэтому всё осталось как было", "The Mac did not recognize you, so nothing has changed"), 403, "not_the_owner");
    }
    if (!this.password) throw new Refusal(word("Первый пароль задают на самом Mac", "The first password is set on the Mac itself"), 403, "on_the_mac");
    const code = this.codes.find((one) => one.code === read(body.code ?? "") && !one.used);
    if (code) code.used = iso(Date.now());
    else if (body.old !== this.password) throw this.refusal();
  }
}
