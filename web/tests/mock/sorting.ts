import type { Move, Moves, Sorting } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

/** Chats in a folder full of different things, and many that move at once (crates/core/src/sorting.rs). A test says what each is about. */
export class Sorter {
  /** What the Mac has found out. Without it every project is one thing. */
  said: Sorting[] = [];
  /** Where chats go in which somebody still answers. */
  private readonly leaving = new Map<string, Move>();
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  private sorting(): Sorting[] {
    const { chats, projects } = this.core.state;
    const isHere = (projectId: string) => (id: string) => chats.some((chat) => chat.id === id && chat.projectId === projectId && !chat.archived && !chat.deletedAt);
    return this.said.map(({ projectId, places, stays }) => ({
      projectId,
      places: places
        .map((place) => ({
          ...place,
          projectId: projects.find(({ path }) => path === place.path)?.id,
          chats: place.chats.filter(({ chatId }) => isHere(projectId)(chatId)),
        }))
        .filter(({ chats }) => chats.length > 0)
        .toSorted((one, other) => other.chats.length - one.chats.length),
      stays: stays.filter(({ chatId }) => isHere(projectId)(chatId)),
    }));
  }

  private isBusy(id: string) {
    return this.core.chat(id).members.some(({ state, queued }) => state !== "idle" || queued > 0);
  }

  private move(moves: Move[]): Moves {
    const done: Moves = { back: [], waits: [], stayed: [], made: [] };
    for (const move of moves) {
      this.leaving.delete(move.chatId);
      const { id: chatId, projectId, folder } = this.core.chat(move.chatId);
      try {
        const to = move.projectId ?? this.projectAt(move.path ?? "", done);
        if (to === projectId && move.folder === folder) continue;
        if (this.isBusy(chatId)) {
          this.leaving.set(chatId, { ...move, projectId: to });
          done.waits.push(chatId);
          continue;
        }
        this.core.moveChat(chatId, to, move.folder);
        done.back.push({ chatId, projectId, ...(folder !== undefined && { folder }) });
      } catch (error) {
        done.stayed.push({ chatId, problem: error instanceof Refusal ? error.message : String(error) });
      }
    }
    return done;
  }

  private projectAt(path: string, done: Moves): string {
    const known = this.core.state.projects.find((project) => project.path === path);
    if (known) return known.id;
    if (!this.said.some(({ places }) => places.some((place) => place.path === path))) {
      throw new Refusal(word("Такой папки нет", "There is no such folder"));
    }
    const { id } = this.core.addProject(path);
    done.made.push(id);
    return id;
  }

  /** Somebody has finished: whoever waits for it goes now. */
  look() {
    for (const [id, { projectId = "", folder }] of this.leaving) {
      if (this.isBusy(id)) continue;
      this.leaving.delete(id);
      this.core.moveChat(id, projectId, folder);
    }
  }

  answer(request: string, _id: string, _url: URL, body: { moves: Move[] }): unknown {
    if (request === "GET sorting") return this.sorting();
    // The address of one chat, and its name is a word.
    return request === "POST chats/:id" ? this.move(body.moves) : undefined;
  }
}
