import type { Bounds } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

/** How far agents go by themselves, wherever that is set, as crates/core/src/bounds.rs keeps it. */
export class Fences {
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  answer(request: string, id: string, body: Bounds): unknown {
    switch (request) {
      case "PUT bounds":
        return this.keep("everywhere", id, body);
      case "PUT projects/:id/bounds":
        return this.keep("projects", id, body);
      case "PUT chats/:id/bounds":
        this.core.chat(id);
        return this.keep("chats", id, body);
      default:
        return undefined;
    }
  }

  keep(where: "everywhere" | "projects" | "chats", id: string, { finish, words = "" }: Bounds): object {
    if (words.length > 4000) throw new Refusal(word("Это слишком длинно", "This is too long"));
    const kept: Bounds = { ...(finish && { finish }), ...(words.trim() && { words: words.trim() }) };
    const { bounds } = this.core.state;
    if (where === "everywhere") bounds.everywhere = kept;
    else if (Object.keys(kept).length > 0) bounds[where][id] = kept;
    else delete bounds[where][id];
    this.core.push({ type: "bounds", bounds });
    return {};
  }
}
