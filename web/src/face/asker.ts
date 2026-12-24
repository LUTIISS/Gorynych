import { isRefusal, Problem } from "@/api/request";

/** The Mac asks something, only this device can answer, and the device wants to see the person first. */
export interface Way<Question, Answer> {
  /** Good for three minutes and for one answer. */
  question(): Promise<Question>;
  /** The system asks the person. Rejects when nothing comes of it. */
  answer(question: Question, signal: AbortSignal): Promise<Answer>;
  /** The Mac looks at the answer. When it is good, whatever follows from it has happened by the end. */
  hand(answer: Answer): Promise<void>;
}

export interface Asking {
  /** "asking": the window of the system is open. "checking": the Mac looks at the answer. */
  step: "idle" | "asking" | "checking";
  problem: string | undefined;
  /** The Mac does not answer. It is asked again by itself, and the person has nothing to do. */
  offline: boolean;
}

export const calm: Asking = { step: "idle", problem: undefined, offline: false };

interface Wires {
  change(asking: Asking): void;
  /** Why it came to nothing, in words. `took`: how long the system has asked. */
  why(error: unknown, took: number): string;
}

export interface Asker {
  /** Gets ready. `byItself`: the person is asked as soon as that is possible, without a touch, and only once. */
  begin(byItself: boolean): void;
  press(): void;
  /** The page has come to the front again. */
  refresh(): void;
  end(): void;
}

const PAUSES = [1000, 2000, 4000, 8000];
/** What is left of the three minutes is enough for the slowest answer (`LONGEST` in keys.ts). */
const GOOD = 60_000;

export function createAsker<Question, Answer>(way: Way<Question, Answer>, wires: Wires): Asker {
  let asking = calm;
  let held: { question: Question; since: number } | undefined;
  let byItself = false;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const over = new AbortController();

  function put(change: Partial<Asking>) {
    if (over.signal.aborted) return;
    asking = { ...asking, ...change };
    wires.change(asking);
  }

  const good = () => (held && Date.now() - held.since < GOOD ? held.question : undefined);

  /** Safari lets a page ask only in the moment of a touch, so the question has to be here before it. */
  async function prepare(): Promise<Question | undefined> {
    clearTimeout(retry);
    try {
      held = { question: await way.question(), since: Date.now() };
      failures = 0;
      put({ offline: false });
      return held.question;
    } catch (error) {
      const offline = error instanceof Problem && !isRefusal(error);
      if (offline && !over.signal.aborted) {
        retry = setTimeout(go, PAUSES[Math.min(failures, PAUSES.length - 1)]);
        failures += 1;
      }
      put({ offline, problem: offline ? undefined : wires.why(error, 0) });
      return undefined;
    }
  }

  async function go() {
    const question = await prepare();
    if (question === undefined || !byItself) return;
    byItself = false;
    await ask(true);
  }

  async function ask(untouched: boolean) {
    if (asking.step !== "idle") return;
    put({ step: "asking", problem: undefined });
    const question = good() ?? (await prepare());
    if (question === undefined) return put({ step: "idle" });
    const began = Date.now();
    try {
      const answer = await way.answer(question, over.signal);
      if (over.signal.aborted) return;
      put({ step: "checking" });
      // After this the screen is another one, and there is nothing left to say here.
      await way.hand(answer);
    } catch (error) {
      const refused = error instanceof Problem;
      // Nobody has touched anything yet, so there is nobody to explain it to. Safari may not even have asked.
      put({ step: "idle", problem: untouched && !refused ? undefined : wires.why(error, Date.now() - began) });
      // An answered question is spent, a question that was only asked is not.
      if (refused && !over.signal.aborted) {
        held = undefined;
        await prepare();
      }
    }
  }

  return {
    begin(wanted) {
      byItself = wanted;
      void go();
    },
    press: () => void ask(false),
    refresh() {
      if (asking.step === "idle" && !good()) void go();
    },
    end() {
      clearTimeout(retry);
      over.abort();
    },
  };
}
