import type { Fall, Push, State } from "../../src/api/types.ts";
import { word } from "./language.ts";

const TRACE = [
  "version 0.16.0, 7E0CB3DF-A453",
  "fell in tokio-rt-worker",
  "  libsystem_kernel.dylib __pthread_kill + 8",
  "  libsystem_c.dylib abort + 124",
  "  Gorynych std::sys::pal::unix::stack_overflow::imp::signal_handler + 812",
  "  Gorynych gorynych_core::risk::acts::Place::one + 96",
  "  Gorynych gorynych_core::risk::acts::Place::look_through + 1204",
].join("\n");

/** What the pretended Mac knows of its own falls (`crates/core/src/falls.rs`). */
export class Falls {
  readonly #state: () => State;
  readonly #push: (push: Push) => void;
  all: Fall[] = [];
  /** What the model makes of it. A test may let it wait or refuse. */
  explains: () => Promise<string> | string = () =>
    word(
      "Горыныч проверял команду агента и застрял на ней, как на слове, которое в словаре объясняют им же самим.\n\nЧаты, файлы и входы не пострадали.\n\nМожно продолжать. Отчёт отправь разработчику кнопкой внизу.",
      "Gorynych was checking a command of an agent and got stuck on it, as on a word that a dictionary explains with itself.\n\nChats, files and sign-ins are fine.\n\nYou can go on. Send the report to the developer with the button below.",
    );

  constructor(state: () => State, push: (push: Push) => void) {
    this.#state = state;
    this.#push = push;
  }

  /** The app has fallen at a command of this member. */
  falls(more: Partial<Fall> = {}): Fall {
    const [chat] = this.#state().chats;
    const hand = { words: "${DOCKER:-docker compose} up -d", memberId: chat!.members[0]!.id, chatId: chat!.id };
    const at = new Date(Date.now() - (this.all.length + 1) * 60_000).toISOString();
    const fall: Fall = { at, version: "0.16.0", kind: "endless", times: 1, trace: TRACE, hand, seen: false, ...more };
    this.all.push(fall);
    this.tell(fall);
    return fall;
  }

  private tell(fall: Fall | null) {
    this.#state().fall = fall ?? undefined;
    this.#push({ type: "fall", fall });
  }

  answer(request: string, id: string, url: URL, body: { at?: string }): unknown {
    if (request === "GET falls") return { falls: this.all };
    if (request === "POST falls/:id" && id === "seen") {
      this.all = this.all.map((fall) => ({ ...fall, seen: true }));
      this.tell(null);
      return {};
    }
    if (request === "POST falls/:id" && id === "explain") return Promise.resolve(this.explains()).then((explained) => this.explained(body.at, explained));
    if (request === "GET health/:id" && id === "report" && url.searchParams.has("fall")) {
      const fall = this.all.find(({ at }) => at === url.searchParams.get("fall"));
      const command = url.searchParams.get("whole") === "true" ? fall?.hand?.words : `a command of ${fall?.hand?.words.length} letters`;
      return { report: `Gorynych ${fall?.version} fell\n${command}\n${fall?.trace}` };
    }
    return undefined;
  }

  private explained(at: string | undefined, explained: string) {
    this.all = this.all.map((fall) => (fall.at === at ? { ...fall, explained } : fall));
    return { explained };
  }
}
