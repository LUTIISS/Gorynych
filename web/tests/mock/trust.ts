import type { Brought, BroughtThing, Provider, Trusted } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";

type Known = Partial<Record<string, "allowed" | "refused">>;
type Bringing = Partial<BroughtThing> & Pick<BroughtThing, "kind" | "name" | "what">;

/** What the folders of projects bring that runs by itself, and what was answered, as crates/core/src/trust.rs keeps it. */
export class Trusts {
  /** What lies in the folder of each project, as a test has put it there. */
  private readonly folders = new Map<string, BroughtThing[]>();
  private readonly known = new Map<string, Known>();
  private readonly how = new Map<string, Pick<Trusted, "how" | "at">>();
  /** Allowed for other branches, by project. */
  readonly elsewhere = new Map<string, number>();
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  /** From now on this lies there, and nothing else. Whatever was answered about it still holds. */
  bring(projectId: string, things: Bringing[]) {
    const { path } = this.core.state.projects.find(({ id }) => id === projectId)!;
    const file = `${path}/.claude/settings.json`;
    this.folders.set(projectId, things.map((thing) => ({ of: "claude", file, isNew: true, isGrave: false, ...thing })));
    this.core.push({ type: "trust", projectId });
  }

  /** The person has said so, here or on another device, or it was so before anybody was asked. */
  settle(projectId: string, allow: boolean, how: Trusted["how"] = "person") {
    const known: Known = {};
    for (const thing of this.folders.get(projectId) ?? []) known[nameOf(thing)] = allow ? "allowed" : "refused";
    this.known.set(projectId, { ...this.known.get(projectId), ...known });
    this.how.set(projectId, allow ? { how, at: new Date().toISOString() } : {});
    this.core.push({ type: "trust", projectId });
  }

  private brought(projectId: string, of?: Provider[]): Brought {
    const known = this.known.get(projectId) ?? {};
    const here = (this.folders.get(projectId) ?? []).filter((thing) => !of || of.includes(thing.of));
    const things = here
      .map((thing) => ({ ...thing, isNew: known[nameOf(thing)] !== "allowed" }))
      .toSorted((one, other) => Number(other.isNew) - Number(one.isNew) || Number(other.isGrave) - Number(one.isGrave));
    const fresh = things.filter(({ isNew }) => isNew);
    const state = fresh.length === 0 ? "open" : fresh.every((thing) => known[nameOf(thing)] === "refused") ? "without" : "asks";
    return { state, version: things.map(nameOf).toSorted().join("\n"), things };
  }

  private toChat(chatId: string): { projectId: string; brought: Brought } {
    const { projectId, members } = this.core.chat(chatId);
    return { projectId, brought: this.brought(projectId, members.map(({ provider }) => provider)) };
  }

  private trusted(projectId: string): Trusted | null {
    const elsewhere = this.elsewhere.get(projectId) ?? 0;
    const brought = this.brought(projectId);
    if (!this.known.has(projectId) || (brought.things.length === 0 && elsewhere === 0)) return null;
    return { projectId, ...brought, ...this.how.get(projectId), elsewhere };
  }

  answer(request: string, id: string, _url: URL, body: { version: string; allow: boolean }): unknown {
    switch (request) {
      case "GET chats/:id/trust":
        return this.toChat(id).brought;
      case "POST chats/:id/trust": {
        const { projectId, brought } = this.toChat(id);
        if (brought.version === body.version) this.settle(projectId, body.allow);
        return this.toChat(id).brought;
      }
      case "GET trust":
        return this.core.state.projects.flatMap((project) => this.trusted(project.id) ?? []);
      case "POST projects/:id/trust":
        if (this.brought(id).version === body.version) {
          this.settle(id, body.allow);
          if (!body.allow) this.elsewhere.delete(id);
        }
        return this.trusted(id);
      default:
        return undefined;
    }
  }
}

const nameOf = ({ of, kind, name, what }: BroughtThing) => [of, kind, name, what].join(" ");
