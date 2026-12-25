import type { Begun, Version } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

const isSame = (one: Version, other?: Version) => one.page === other?.page && one.change === other.change;

/** What was begun and not sent, by the rules of crates/core/src/begun.rs. They are written apart from what the page expects. */
export class Unsent {
  /** What a page says is taken as always and kept nowhere, for a walk through many places. */
  forgets = false;
  private readonly over = new Set<string>();
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  answer(request: string, id: string, body: any, device: string): Begun | object | undefined {
    if (request === "PUT begun/:id") return this.keep(id, body, device);
    if (request !== "DELETE begun/:id") return undefined;
    this.end(id);
    return {};
  }

  /** Somebody else, on the iPhone, has written it. */
  write(begun: Partial<Begun>): Begun {
    const id = begun.id ?? `begun-${this.core.state.begun.length + 1}`;
    const change = (this.core.state.begun.find((one) => one.id === id)?.version.change ?? 0) + 1;
    return this.put({ id, words: "", at: new Date().toISOString(), device: "iPhone", version: { page: "iphone", change }, ...begun });
  }

  /** It was sent, emptied or thrown away. */
  end(id: string | undefined) {
    if (id === undefined) return;
    this.over.add(id);
    const { state } = this.core;
    if (!state.begun.some((one) => one.id === id)) return;
    state.begun = state.begun.filter((one) => one.id !== id);
    this.core.push({ type: "begun_gone", id });
  }

  endOf(chatId: string) {
    for (const { id } of this.core.state.begun.filter((one) => one.chatId === chatId)) this.end(id);
  }

  private keep(id: string, { chatId, words, files, choice, version, seen }: any, device: string): Begun {
    if (this.over.has(id)) throw new Refusal(word("Этого черновика уже нет", "This draft is gone"), 409, "over");
    const held = this.core.state.begun.find((one) => one.id === id);
    if (held?.version.page === version.page) {
      if (held!.version.change >= version.change) return held!;
    } else if (held && !isSame(held.version, seen)) {
      const problem = word("Этот черновик уже правят на другом устройстве", "This draft has been changed on another device");
      throw new Refusal(problem, 409, "elsewhere");
    }
    if (chatId) this.core.chat(chatId);
    const there = (files as string[]).flatMap((file) => this.core.shelf.kept.get(file)?.file ?? []);
    const { name } = this.core.devices.find((one) => one.id === device) ?? {};
    const begun = { id, chatId, words, files: there, choice, version, at: new Date().toISOString(), device: name };
    return this.forgets ? begun : this.put(begun);
  }

  private put(begun: Begun): Begun {
    const { state } = this.core;
    state.begun = [...state.begun.filter(({ id }) => id !== begun.id), begun];
    this.core.push({ type: "begun", begun });
    return begun;
  }
}
