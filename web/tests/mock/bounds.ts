import type { Act, Bounds, Finish, Never } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

/** How far agents go by themselves, wherever that is set, as crates/core/src/bounds.rs keeps it. */
export class Fences {
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  answer(request: string, id: string, body: Bounds & { always?: boolean }): unknown {
    switch (request) {
      case "PUT bounds":
        return this.keep("everywhere", id, body);
      case "PUT projects/:id/bounds":
        return this.keep("projects", id, body);
      case "PUT chats/:id/bounds":
        this.core.chat(id);
        return this.keep("chats", id, body);
      case "POST refusals/:id":
        return this.letThrough(id, body.always === true);
      default:
        return undefined;
    }
  }

  keep(where: "everywhere" | "projects" | "chats", id: string, { finish, never = {}, words = "" }: Bounds): object {
    if (words.length > 4000) throw new Refusal(word("Это слишком длинно", "This is too long"));
    const kept: Bounds = {
      ...(finish && { finish }),
      ...(Object.keys(never).length > 0 && { never }),
      ...(words.trim() && { words: words.trim() }),
    };
    const { bounds } = this.core.state;
    if (where === "everywhere") bounds.everywhere = kept;
    else if (Object.keys(kept).length > 0) bounds[where][id] = kept;
    else delete bounds[where][id];
    this.core.push({ type: "bounds", bounds });
    return {};
  }

  /** What was refused is allowed after all. The agent hears it as a message of the person. */
  private letThrough(id: string, always: boolean): object {
    const { events } = this.core;
    const refused = events.find(({ body }) => body.kind === "refused" && body.id === id);
    const isDone = events.some(({ body }) => body.kind === "ask_done" && body.id === id);
    if (refused?.body.kind !== "refused" || isDone) throw new Refusal(word("На это уже ответили", "This has already been answered"));
    const { chatId, memberId = "", body } = refused;
    if (always) this.open(chatId, body.beyond);
    const text = always
      ? word(`Разрешаю в этом чате: «${body.title}»`, `Go ahead, in this chat from now on: “${body.title}”`)
      : word(`Разрешаю один раз: «${body.title}»`, `Go ahead, just this once: “${body.title}”`);
    this.core.store(chatId, { kind: "user", text, to: [memberId] });
    this.core.store(chatId, { kind: "ask_done", id, allowed: true }, memberId);
    return {};
  }

  /** Only what the tests press for: a step of the line, or the main branch. */
  private open(chatId: string, beyond: Act[]) {
    const steps: Partial<Record<Act, Finish>> = { commit: "commit", push: "branch", draft: "draft", ready: "ready" };
    const things: Partial<Record<Act, Never>> = { commit_main: "main", push_main: "main", keys: "keys", web: "web" };
    const { finish, never, words } = this.core.state.bounds.chats[chatId] ?? {};
    const opened = Object.fromEntries(beyond.flatMap((act) => (things[act] ? [[things[act], false]] : [])));
    this.keep("chats", chatId, { finish: beyond.map((act) => steps[act]).findLast(Boolean) ?? finish, never: { ...never, ...opened }, words });
  }
}
