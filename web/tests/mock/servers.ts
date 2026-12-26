import { posix } from "node:path";
import type { Container, Containers, Resting, Server, Servers } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

const MB = 1024 * 1024;
const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

/** What runs for the projects of the pretended Mac, as crates/core/src/servers.rs and containers.rs tell it. */
export class Running {
  readonly #core: MockCore;
  readonly of: Record<string, Servers> = {};
  readonly containers: Record<string, Containers> = {};
  /** What a server says against its start. */
  against?: string;
  /** What the servers write, by the name under which they are kept. */
  readonly said: Record<string, string> = {};
  #count = 0;

  constructor(core: MockCore) {
    this.#core = core;
  }

  here(projectId: string): Servers {
    this.of[projectId] ??= { runs: [], rests: [], agents: [] };
    // Whoever is at work has a program.
    const chats = this.#core.state.chats.filter((chat) => chat.projectId === projectId);
    this.of[projectId].agents = chats.flatMap((chat) =>
      chat.members.filter(({ state }) => state !== "idle").map(({ id }, place) => ({ chatId: chat.id, memberId: id, memory: (380 + 40 * place) * MB, processor: 12 })),
    );
    return this.of[projectId];
  }

  /** One that an agent has started, or the person in a terminal. */
  run(projectId: string, name: string, { memory = 142, folder = "", ...more }: Partial<Server> = {}): Server {
    this.#count += 1;
    const command = `node /opt/homebrew/bin/${name}`;
    const home = this.#core.state.projects.find(({ id }) => id === projectId)!.path;
    const about = { id: `${4000 + this.#count}-1`, name, command, folder: posix.join(home, folder), since: at(-134), memory: memory * MB };
    const server: Server = { processor: 1, kept: `k${this.#count}`, isKnown: false, hasLog: false, ...about, ...more };
    this.here(projectId).runs.push(server);
    return server;
  }

  rest(projectId: string, name: string, more: Partial<Resting> = {}): Resting {
    const { id: _id, ports: _ports, since: _since, memory: _memory, processor: _processor, kept, ...server } = this.run(projectId, name);
    this.here(projectId).runs.pop();
    const rests: Resting = { ...server, kept: kept!, at: at(-25), ...more };
    this.here(projectId).rests.push(rests);
    return rests;
  }

  compose(projectId: string, group: string, all: (Partial<Container> & { name: string })[]) {
    const one = ({ name, ...more }: Partial<Container> & { name: string }): Container => ({ id: `${group}-${name}`, name, image: `${name}:latest`, group, runs: true, isIll: false, ...more });
    this.containers[projectId] = { docker: "on", hasCompose: true, all: [...(this.containers[projectId]?.all ?? []), ...all.map(one)] };
  }

  #toRest(projectId: string, server: Server) {
    const here = this.here(projectId);
    here.runs = here.runs.filter((one) => one !== server);
    const { name, command, folder, chatId, kept, isKnown, hasLog } = server;
    if (kept) here.rests.unshift({ kept, name, command, folder, chatId, at: at(0), isKnown, hasLog });
  }

  #start(projectId: string, kept: string, agreed: boolean) {
    const here = this.here(projectId);
    const rests = here.rests.find((one) => one.kept === kept);
    if (!rests) throw new Refusal(word("Этой команды здесь больше нет", "This command is not here any more"));
    if (!rests.isKnown && !agreed) throw new Refusal(word("Сначала посмотри, что запустится", "Look first at what will be started"));
    if (this.against) throw new Refusal(word(`Сразу закончился: ${this.against}`, `It ended at once: ${this.against}`));
    here.rests = here.rests.filter((one) => one !== rests);
    this.#count += 1;
    const { at: _at, ...server } = rests;
    here.runs.push({ ...server, id: `${4000 + this.#count}-1`, ports: [5173], since: at(0), memory: 60 * MB, isKnown: true, hasLog: true });
  }

  /** The real one hands the site over at another port of its address (apps/server/src/sites.rs). */
  show({ project, port, way }: { project: string; port: number; way: string }) {
    const { runs } = this.here(project);
    const containers = this.containers[project]?.all.filter((one) => one.runs) ?? [];
    if (![...runs, ...containers].some(({ ports = [] }) => ports.includes(port))) {
      throw new Refusal(word("На этом порту у проекта сейчас ничего не работает", "Nothing of this project is running at this port right now"));
    }
    return { url: `${this.#core.phoneUrl}/a-site-of-the-mac/${port}${way}` };
  }

  answer(method: string, path: string, asked: URLSearchParams, body: any): object | undefined {
    const [, , , projectId = "", what = "", name = ""] = path.split("/").map(decodeURIComponent);
    const here = this.here(projectId);
    const runs = here.runs.find(({ id }) => id === name);
    const whose = /^\/api\/projects\/[^/]+\/containers\/([^/]+)\/log$/.exec(path)?.[1];
    if (whose) return { said: this.said[whose] ?? "" };
    switch (`${method} ${posix.join(what, name && ":name")}`) {
      case "GET servers":
        return here;
      case "GET servers/:name":
        return { said: this.said[name] ?? "" };
      case "POST servers/:name":
        if (!body.again) return this.#start(projectId, name, body.agreed === true), {};
        if (!runs?.kept) throw new Refusal(word("Эта программа уже закончилась", "This program has ended already"));
        this.#toRest(projectId, runs);
        return this.#start(projectId, runs.kept, body.agreed === true), {};
      case "DELETE servers/:name":
        if (asked.get("forget") === "true") return (here.rests = here.rests.filter(({ kept }) => kept !== name)), {};
        if (!runs) throw new Refusal(word("Эта программа уже закончилась", "This program has ended already"));
        this.#toRest(projectId, runs);
        this.#core.setLeft(this.#core.state.left.filter(({ id }) => id !== name));
        return {};
      case "GET containers":
        return this.containers[projectId] ?? { docker: "missing", hasCompose: false, all: [] };
      case "POST containers":
        for (const one of this.containers[projectId]!.all.filter(({ id }) => body.ids.includes(id))) {
          one.runs = body.on;
          one.memory = body.on ? 25 * MB : undefined;
        }
        return {};
    }
    return undefined;
  }
}

/** A project with everything that may stand there: of two chats and of a terminal, at rest, and in containers. */
export function withServers(core: MockCore) {
  const { servers } = core;
  const [chat, other] = core.state.chats.filter(({ projectId, id }) => projectId === "gorynych" || id === "order").map(({ id }) => id);
  servers.run("gorynych", "npm run dev", { ports: [5173], chatId: chat, isKnown: true, hasLog: true, folder: "web", processor: 38 });
  servers.run("gorynych", "next dev --turbopack --port 3000", { ports: [3000, 24678], chatId: other, memory: 1240 });
  servers.run("gorynych", "http.server 8000", { ports: [8000], memory: 21, folder: "docs/site" });
  servers.rest("gorynych", "storybook dev", { isKnown: true, chatId: chat });
  servers.rest("gorynych", "cargo run --bin gorynych");
  servers.compose("gorynych", "shop", [
    { name: "db", image: "postgres:16-alpine", ports: [5432], memory: 200 * MB, processor: 12 },
    { name: "cache", image: "redis:7", ports: [6379], memory: 11 * MB, isIll: true },
    { name: "worker", image: "shop-worker", runs: false },
  ]);
  servers.said[servers.of.gorynych!.runs[0]!.kept!] = word(
    "  VITE v7.3.0  готов за 214 мс\n\n  Local:   http://localhost:5173/\n\n21:45:12 страница обновлена src/limits-tabs.tsx",
    "  VITE v7.3.0  ready in 214 ms\n\n  Local:   http://localhost:5173/\n\n9:45:12 PM page reload src/limits-tabs.tsx",
  );
}
