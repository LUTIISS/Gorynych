import type { Disk, Health, Running, State, Mishap } from "../../src/api/types.ts";
import { word } from "./language.ts";

const MB = 1_000_000;
const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

/** How the pretended Mac itself is. Whoever is at work has a program, and nobody rests until a test says so. */
export class HowItIs {
  readonly #state: () => State;
  isTight = false;
  /** Programs that have finished and only wait. */
  resting: Running[] = [];
  /** Since when somebody at work has not said or done anything, by member. */
  readonly silent = new Map<string, string>();
  disk: Disk = {
    left: 12_400 * MB,
    places: [
      { what: "voice", size: 574 * MB },
      { what: "accounts", size: 412 * MB },
      { what: "drawn", size: 186 * MB },
      { what: "chats", size: 84 * MB },
      { what: "copies", size: 61 * MB },
      { what: "files", size: 51 * MB },
      { what: "before", size: 12 * MB },
      { what: "skills", size: 3 * MB },
    ],
    spare: 186 * MB,
  };
  troubles: Mishap[] = [];
  /** The real service writes it (`report` in crates/core/src/health.rs). */
  readonly report = "Gorynych 0.13.0, aarch64\nopen since 2026-12-24T16:00:00Z";

  constructor(state: () => State) {
    this.#state = state;
  }

  /** The member of a chat has finished, and the program is closed in so many minutes. */
  rest(chatId: string, memberId: string, minutes: number) {
    this.resting.push({ memberId, chatId, since: at(-48), memory: 290 * MB, processor: 0, restsUntil: at(minutes) });
  }

  /** What usually goes wrong in a week. */
  hadABadWeek(chatId: string, memberId: string) {
    this.troubles = [
      { at: at(-95), times: 1 },
      { at: at(-340), times: 3, problem: word("Нет связи с сервером Anthropic", "No connection to the server of Anthropic"), chatId, memberId },
      { at: at(-2 * 24 * 60), times: 1, problem: word("Вышел лимит, сброс в 17:00", "The limit is reached, it resets at 5 PM"), chatId, memberId },
    ];
  }

  /** Everything that can want a hand at once. */
  wantsAHand(chats: State["chats"]) {
    const [chat] = chats;
    this.isTight = true;
    for (const member of chat!.members) this.rest(chat!.id, member.id, 6);
    const busy = chats.flatMap(({ members }) => members).find(({ state }) => state === "working");
    if (busy) this.silent.set(busy.id, at(-14));
    this.hadABadWeek(chat!.id, chat!.members[0]!.id);
  }

  private health(): Health {
    const all = this.#state().chats.flatMap((chat) => chat.members.map((member) => ({ chat, member })));
    const working = all.filter(({ member }) => member.state !== "idle");
    const programs = working.map(({ chat, member }, place): Running => {
      const silentSince = this.silent.get(member.id);
      const more = silentSince ? { silentSince, processor: 0 } : { processor: 12 };
      return { memberId: member.id, chatId: chat.id, since: at(-34 - place * 9), memory: (412 - place * 60) * MB, ...more };
    });
    return {
      since: at(-252),
      programs: [...programs, ...this.resting],
      parts: [
        { what: "app", memory: 48 * MB, processor: 1 },
        { what: "window", memory: 312 * MB, processor: 3 },
        { what: "tunnel", memory: 22 * MB, processor: 0 },
      ],
      isTight: this.isTight,
    };
  }

  answer(request: string, id: string): unknown {
    if (request === "GET health") return this.health();
    if (request === "POST health/:id" && id === "explain") return { explained: word("Сейчас всё в порядке. Вчера один раз пропадала связь с Anthropic, это уже позади.", "All is well now. Yesterday the line to Anthropic was gone once, and that is over.") };
    if (request === "GET health/:id") return { disk: this.disk, troubles: this.troubles, report: { report: this.report } }[id];
    return undefined;
  }

  free(what: "memory" | "disk") {
    if (what === "memory") this.resting = [];
    else this.disk = { ...this.disk, places: this.disk.places.filter((place) => place.what !== "drawn"), spare: 0 };
    return {};
  }
}
