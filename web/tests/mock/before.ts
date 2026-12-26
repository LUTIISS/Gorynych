import type { ChatEvent, FileBefore, FileHand, FilesBefore, FilesReturned, FilesWish } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

const WRITES = ["Правка", "Edit"];
const NEW = ["Новый файл", "New file"];
const CODE = /\.(tsx?|css|rs|html|json)$/;

interface Place {
  seq?: number;
  way?: string;
}

type Back = { key: string } & Place & FilesWish;

/**
 * The files of the folders as they were before each message, as crates/core/src/before.rs keeps them. By itself it knows what the chat
 * says: whatever its agents have named goes back. A test lays down everything else.
 */
export class Before {
  /** What there is to go back in a chat, in place of what its events say. */
  readonly lists = new Map<string, FilesBefore>();
  /** Why nothing can be read or put back at this moment. */
  trouble?: Refusal;
  bytes = 12_400_000;
  private readonly core: MockCore;
  /** What went back, by the moment before that. */
  private readonly returns = new Map<string, { chatId: string; seq: number; files: string[] }>();
  /** Somebody has written into a file since: then it is another one. */
  private readonly versions = new Map<string, number>();

  constructor(core: MockCore) {
    this.core = core;
  }

  /** Files as the real one tells them, with what is usual filled in. */
  lay(chatId: string, files: (Partial<FileBefore> & { name: string })[], more: Partial<FilesBefore> = {}) {
    this.lists.set(chatId, { files: files.map((file) => this.file(chatId, file)), ...more });
  }

  /** Somebody else has been there: the one who has read the list before that has an old one. */
  touch(chatId: string, name: string, by: FileHand = { who: "you" }) {
    this.versions.set(`${chatId} ${name}`, (this.versions.get(`${chatId} ${name}`) ?? 0) + 1);
    const list = this.lists.get(chatId);
    const file = list?.files.find((file) => file.name === name);
    if (file) Object.assign(file, { ours: false, by: [...(file.by ?? []), by], version: this.versionOf(chatId, name) });
  }

  private versionOf = (chatId: string, name: string) => `644 ${name} ${this.versions.get(`${chatId} ${name}`) ?? 0}`;

  private file(chatId: string, { name, ...more }: Partial<FileBefore> & { name: string }): FileBefore {
    const { projectId, folder } = this.core.chat(chatId);
    const place = folder ?? this.core.state.projects.find(({ id }) => id === projectId)!.path;
    const kind = CODE.test(name) ? "code" : "text";
    const ours = !more.by && !more.but;
    return { name, path: `${place}/${name}`, kind, how: "back", ours, version: this.versionOf(chatId, name), ...more };
  }

  private list(chatId: string, { seq, way }: Place): FilesBefore {
    if (this.core.state.settings.filesBack === false) return { no: "off", files: [] };
    const laid = this.lists.get(chatId);
    if (laid) return laid;
    const from = seq ?? (way ? this.core.ways.beginOf(chatId, way) : Number.POSITIVE_INFINITY);
    const files = new Map<string, FileBefore>();
    for (const event of this.core.events.filter((event) => event.chatId === chatId && event.seq > from)) {
      for (const name of namesIn(event)) {
        if (this.isBack(chatId, name, event.seq)) continue;
        const how = NEW.includes((event.body as { name: string }).name) ? "goes" : "back";
        files.set(name, files.get(name) ?? this.file(chatId, { name, how }));
      }
    }
    return { files: [...files.values()].sort((one, other) => one.name.localeCompare(other.name)) };
  }

  /** It went back after this, and nobody has undone that. */
  private isBack = (chatId: string, name: string, seq: number) =>
    [...this.returns.values()].some((one) => one.chatId === chatId && one.seq > seq && one.files.includes(name));

  /** Which files go back, by what the person has seen. Refuses when somebody else has been there since. */
  look(chatId: string, place: Place, wish: FilesWish): string[] {
    const { files, no } = this.list(chatId, place);
    if (no) throw new Refusal(word("Эти файлы уже не вернуть", "These files cannot be put back any more"));
    const wanted = files.filter((file) => {
      const seen = wish.files.find(({ name }) => name === file.name);
      if (seen && seen.version !== file.version && !file.ours) {
        const problem = word("Файлы успели измениться, поэтому ничего не вернулось. Посмотри на список ещё раз", "The files have changed meanwhile, so nothing was put back. Look at the list once more");
        throw new Refusal(problem, 409, "changed");
      }
      return seen !== undefined || (wish.rest && file.ours);
    });
    return wanted.map(({ name }) => name);
  }

  /** They are back, and the chat says so. */
  tell(chatId: string, files: string[], undoes?: string): FilesReturned {
    const moment = String(this.returns.size + 1);
    const event = this.core.store(chatId, { kind: "returned", files, moment, undoes });
    this.returns.set(moment, { chatId, seq: undoes ? 0 : event.seq, files });
    const list = this.lists.get(chatId);
    if (list && !undoes) this.lists.set(chatId, { ...list, files: list.files.filter(({ name }) => !files.includes(name)) });
    return { files, moment };
  }

  private undo(chatId: string, moment: string): FilesReturned {
    const { files } = this.returns.get(moment)!;
    this.returns.set(moment, { chatId, seq: 0, files });
    return this.tell(chatId, files, moment);
  }

  answer(request: string, path: string, url: URL, body: unknown): unknown {
    const [, , , rawId = "", , more] = path.split("/");
    const id = decodeURIComponent(rawId);
    if (this.trouble && request.endsWith("chats/:id/before")) throw this.trouble;
    const busy = () => {
      if (!this.core.chat(id).members.some(({ state }) => state !== "idle")) return;
      throw new Refusal(word("Пока агент работает, файлы не вернуть. Останови ответ и попробуй ещё раз", "Files cannot be put back while an agent is at work. Stop the answer and try again"));
    };
    switch (request) {
      case "GET chats/:id/before": {
        const seq = url.searchParams.get("seq");
        return this.list(id, { seq: seq === null ? undefined : Number(seq), way: url.searchParams.get("way") ?? undefined });
      }
      case "POST chats/:id/before": {
        const { key, seq, way, moment, ...wish } = body as Back & { moment?: string };
        return this.core.onlyOnce(key, () => {
          busy();
          return more === "undo" ? this.undo(id, moment!) : this.tell(id, this.look(id, { seq, way }, wish));
        });
      }
      case "GET before":
        return { bytes: this.bytes };
      case "DELETE before":
        this.bytes = 0;
        return {};
      default:
        return undefined;
    }
  }
}

function namesIn({ body }: ChatEvent): string[] {
  return body.kind === "tool" && !body.failed && [...WRITES, ...NEW].includes(body.name) ? body.title.split(", ") : [];
}
