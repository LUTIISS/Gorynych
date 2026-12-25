import type { Copies, InsideCopy, OneCopy } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";
import { earlier } from "./world.ts";

const DAY = 24 * 60 * 60_000;
const USUAL = "/Users/me/Gorynych Backups";

const copy = (days: number, size: number): OneCopy => {
  const at = earlier(days * DAY + 60_000);
  return { name: `${at.slice(0, 10)} ${at.slice(11, 16).replace(":", ".")}.zip`, at, size };
};

/** Copies of the chats, as crates/core/src/copies.rs makes them and brings something back from one. */
export class CopyShelf {
  folder = USUAL;
  list: OneCopy[] = [copy(0, 12_400_000), copy(1, 12_300_000), copy(2, 11_900_000), copy(9, 9_800_000)];
  files = 48_000_000;
  problem?: string;
  /** What is in each of them. */
  inside: Omit<InsideCopy, "at"> = { chats: 48, missing: 12 };
  /** The titles of the chats that come back. */
  lost: string[] = [];
  /** Until this has come nothing goes on. */
  gate?: Promise<void>;
  private doing?: Copies["doing"];
  private returnedLast?: Copies["returned"];
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  private now(): Copies {
    const { folder, list, files, doing, problem, returnedLast: returned } = this;
    const data = "/Users/me/Library/Application Support/Gorynych";
    return { data, folder, isUsual: folder === USUAL, list, files, doing, problem, returned };
  }

  private tell(change: { doing?: Copies["doing"] }) {
    this.doing = change.doing;
    this.core.push({ type: "copies", copies: this.now() });
  }

  /** Undefined when the request is about something else. */
  answer(request: string, id: string, _url: URL, body: any): unknown {
    switch (request) {
      case "GET copies":
        return this.now();
      case "POST copies":
        void this.make();
        return {};
      case "PUT copies/:id":
        if (body.path !== null && body.path.startsWith("/Users/me/Library/Application Support")) {
          throw new Refusal(word("Эта папка пропадёт вместе с приложением. Выбери другую", "This folder would go together with the app. Choose another one"));
        }
        this.folder = body.path === null ? USUAL : `${body.path}/Gorynych Backups`;
        this.list = [];
        this.files = 0;
        this.tell({});
        return this.now();
      case "POST copies/:id":
        return id === "reveal" ? {} : undefined;
      case "GET copies/:id": {
        const found = this.list.find(({ name }) => name === id);
        if (!found) throw new Refusal(word("Такой копии больше нет", "This copy is gone"));
        return { at: found.at, ...this.inside };
      }
      case "POST copies/:id/return":
        void this.bringBack(this.list.find(({ name }) => name === id)!);
        return {};
      default:
        return undefined;
    }
  }

  private async make() {
    this.tell({ doing: { kind: "copying" } });
    await this.gate;
    if (this.problem === undefined) this.list = [copy(0, 12_600_000), ...this.list];
    this.tell({});
  }

  private async bringBack({ at }: OneCopy) {
    const total = this.lost.length;
    this.tell({ doing: { kind: "returning", done: 0, total } });
    const { projects, accounts } = this.core.state;
    await this.gate;
    for (const [done, title] of this.lost.entries()) {
      const project = projects[0] ?? this.core.addProject("/Users/me/Projects/gorynych");
      const chat = this.core.addChat({ projectId: project.id, title, createdAt: at, updatedAt: at, members: [{ accountId: accounts[0]!.id }] });
      this.core.pushChat(chat.id);
      this.tell({ doing: { kind: "returning", done: done + 1, total } });
    }
    this.returnedLast = { at, chats: total, ended: new Date().toISOString() };
    this.tell({});
  }
}
