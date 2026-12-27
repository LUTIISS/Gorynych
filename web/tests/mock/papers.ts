import type { Cell, Extent, Paper, PaperInside, PaperKind, PaperOfChat, PaperTable, Sight, Why } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

/** A file on the pretend Mac. */
export interface OnDisk {
  kind: PaperKind;
  /** What is written in it. */
  text?: string;
  /** Of every page, in points. */
  pages?: [number, number][];
  picture?: Extent & { plain: boolean };
  /** What a folder or an archive has in it. */
  inside?: PaperInside["entries"];
  /** As a browser takes it, for a sound or a film. */
  media?: { type: string; bytes: Buffer };
  /** Only the first of its pages is known here. */
  onlyFirst?: boolean;
  /** By the name of the sheet. A name of nothing is a file of plain text. */
  sheets?: Record<string, Cell[][]>;
  size?: number;
  /** The member of the chat that has made it. */
  by?: string;
  /** It is there, and cannot be shown. */
  but?: Why;
}

interface Kept extends OnDisk {
  changed: string;
  version: number;
}

const HOME = "/Users/me";

/** The words of the real core are longer. Here they only have to be told apart. */
const problems = (): Partial<Record<Why, string>> => ({
  not_named: word("Этот файл здесь никто не называл", "Nobody has named this file here"),
  gone: word("Этого файла нет на месте", "This file is not there"),
  secret: word("Здесь могут лежать ключи", "There may be keys in it"),
  closed: word("macOS не пускает в эту папку", "macOS does not let us into this folder"),
  asks: word("На экране Mac сейчас вопрос macOS", "macOS is asking on the screen of the Mac"),
});

/** Draws the pages of the pretend files. It is given by the tests, so that the page alone needs nothing of them. */
export type Draw = (page: number, width: number, height: number) => Buffer;

/** Files that chats speak of, as crates/core/src/papers.rs has them. The tests put them there. */
export class Papers {
  private readonly disk = new Map<string, Kept>();
  /** What stands between the core and a path: a question of macOS, or its no. */
  readonly closed = new Map<string, Why>();
  /** Files that agents have made here and that may have gone since. */
  readonly made = new Set<string>();
  draw: Draw = () => Buffer.alloc(0);
  /** What the page has asked the Mac to open or to show. */
  readonly opened: { path: string; show: boolean }[] = [];
  private readonly core: MockCore;
  private count = 0;

  constructor(core: MockCore) {
    this.core = core;
  }

  /** Written, or written anew. */
  put(path: string, file: OnDisk) {
    this.count += 1;
    this.disk.set(path, { ...file, changed: new Date().toISOString(), version: this.count });
    this.made.add(path);
  }

  /** Everything that lies on the pretend Mac. */
  all(): [path: string, file: OnDisk][] {
    return [...this.disk];
  }

  drop(path: string) {
    this.disk.delete(path);
  }

  private about(path: string): Omit<Paper, "said"> {
    const file = this.disk.get(path);
    const name = path.split("/").at(-1)!;
    const but = this.closed.get(path) ?? (file ? undefined : "gone");
    const size = file?.kind === "folder" ? undefined : (file?.size ?? file?.text?.length ?? 1200);
    return { path, name, kind: file?.kind ?? "other", size, changed: file?.changed, but };
  }

  /** Every way in which a path of this Mac may be written in a chat. What stands in a block of code names nothing. */
  private namedIn(chatId: string, text: string): Paper[] {
    const { projectId } = this.core.chat(chatId);
    const project = this.core.state.projects.find(({ id }) => id === projectId)?.path;
    let words = text.replace(/```[\s\S]*?(```|$)/g, (block) => " ".repeat(block.length));
    const paths = [...new Set([...this.disk.keys(), ...this.closed.keys(), ...this.made])];
    const ways = paths.flatMap((path) => {
      const inside = project && path.startsWith(`${project}/`) ? [path.slice(project.length + 1)] : [];
      const all = [path, path.replace(HOME, "~"), ...inside];
      // Any word can be the name of some folder. With a sign of a path in it one is meant.
      const isFolder = this.disk.get(path)?.kind === "folder";
      const said = isFolder ? all.flatMap((one) => [`${one}/`, one]).filter((one) => one.includes("/")) : all;
      return said.map((said) => ({ path, said }));
    });
    const found = new Map<string, Paper & { at: number }>();
    // The longest first, and what it has taken belongs to no other.
    for (const { path, said } of ways.toSorted((a, b) => b.said.length - a.said.length)) {
      for (let at = words.indexOf(said); at !== -1; at = words.indexOf(said)) {
        const line = /^:(\d+)/.exec(words.slice(at + said.length))?.[1];
        const whole = line ? `${said}:${line}` : said;
        if (!found.has(whole)) found.set(whole, { ...this.about(path), said: whole, line: line ? Number(line) : undefined, at });
        words = words.slice(0, at) + " ".repeat(whole.length) + words.slice(at + whole.length);
      }
    }
    return [...found.values()].toSorted((a, b) => a.at - b.at).map(({ at: _at, ...paper }) => paper);
  }

  private open(path: string): Kept {
    const why = this.closed.get(path) ?? (this.disk.has(path) ? undefined : this.made.has(path) ? "gone" : "not_named");
    if (why) throw new Refusal(problems()[why] ?? why, 422, why);
    return this.disk.get(path)!;
  }

  /** By the path: who has only looked into it in this chat. */
  readonly looks = new Map<string, Map<string, string[]>>();

  private lookedInto(chatId: string): PaperOfChat[] {
    return [...(this.looks.get(chatId) ?? [])].map(([path, usedBy]) => {
      const { kind, size = 0 } = this.disk.get(path)!;
      const at = this.core.events.at(-1)!.at;
      return { path, name: path.split("/").at(-1)!, kind, size, changed: at, how: "used", at, memberId: usedBy[0], usedBy };
    });
  }

  /** What was made or changed by agents in a chat, and what the person has named there. The newest first. */
  private ofChat(chatId: string): PaperOfChat[] {
    const found = new Map<string, PaperOfChat>();
    for (const { at, memberId, body, chatId: of } of this.core.events) {
      if (of !== chatId || !("text" in body)) continue;
      for (const { path, name, kind, size = 0, changed = at, but } of this.namedIn(chatId, body.text)) {
        if (but || kind === "folder") continue;
        const by = this.disk.get(path)?.by ?? memberId;
        if (by === undefined && found.has(path)) continue;
        const how = by === undefined ? "given" : found.get(path)?.memberId ? "changed" : "made";
        const given = how === "given" || found.get(path)?.given;
        // Behind all that came before.
        found.delete(path);
        found.set(path, { path, name, kind, size, changed, how, at, memberId: by, given });
      }
    }
    return [...found.values(), ...this.lookedInto(chatId)].toReversed();
  }

  /** Bytes, or something to be sent as JSON. `chatId`: undefined when somebody goes through the folder of a project. */
  answer(method: string, chatId: string | undefined, what: string, asked: URLSearchParams, body: any): object | { bytes: Buffer; headers: Record<string, string> } {
    if (chatId !== undefined) return this.ofOne(method, chatId, what, asked, body);
    const path = asked.get("path") ?? body?.path ?? "";
    const isKnown = this.core.state.projects.some((project) => path.startsWith(`${project.path}/`) || path.startsWith(`${project.path}-trees/`));
    if (!isKnown) throw new Refusal(problems().not_named!, 422, "not_named");
    return this.ofOne(method, "", what, asked, body);
  }

  private ofOne(method: string, chatId: string, what: string, asked: URLSearchParams, body: any): object | { bytes: Buffer; headers: Record<string, string> } {
    if (chatId) this.core.chat(chatId);
    if (`${method} ${what}` === "GET ") return { papers: this.ofChat(chatId) };
    if (`${method} ${what}` === "POST ") {
      const events = this.core.events.filter((event) => event.chatId === chatId && body.seqs.includes(event.seq));
      const said = events.map(({ seq, body }) => [seq, "text" in body ? this.namedIn(chatId, body.text) : []]);
      return { papers: Object.fromEntries(said) };
    }
    if (`${method} ${what}` === "POST open") {
      if (!this.core.app) throw new Refusal(word("Это можно только в окне приложения на самом Mac", "This can only be done in the window of the app on the Mac itself"));
      this.open(body.path);
      this.opened.push({ path: body.path, show: body.show === true });
      return {};
    }
    const path = asked.get("path") ?? "";
    const file = this.open(path);
    const { kind, text, pages, picture, sheets, size, by, but, changed, version } = file;
    const name = path.split("/").at(-1)!;
    switch (what) {
      case "look":
        return { path, name, kind, size: size ?? text?.length ?? 1200, changed, version: `v${version}`, by, sizes: pages, picture, onlyFirst: file.onlyFirst, but } satisfies Sight;
      case "text":
        if (text === undefined) throw new Refusal("not_drawn", 422, "not_drawn");
        return { text };
      case "inside":
        if (kind === "folder" && !file.inside) throw new Refusal("wide", 422, "wide");
        return { entries: file.inside ?? [] } satisfies PaperInside;
      case "locked":
        // The real one takes much more out of it.
        return { bytes: Buffer.from((text ?? "").replace(/<script[\s\S]*?<\/script>/g, "")), headers: { ...shown, "content-type": "text/html; charset=utf-8", "content-security-policy": LOCKED_PAGE } };
      case "table": {
        const names = Object.keys(sheets ?? {});
        const rows = sheets?.[names[Number(asked.get("sheet"))]!];
        if (!rows) throw new Refusal("not_drawn", 422, "not_drawn");
        const isLong = rows.length > 5000;
        return { sheets: names.filter(Boolean), rows: rows.slice(0, 5000), ...(isLong && { more: rows.length - 5000 }) } satisfies PaperTable;
      }
      case "page": {
        if (but) throw new Refusal(but, 422, but);
        const wanted = Number(asked.get("width"));
        const [width, height] = pages?.[Number(asked.get("page")) - 1] ?? [picture?.width ?? 0, picture?.height ?? 0];
        const across = pages ? wanted : Math.min(wanted, width);
        return { bytes: this.draw(Number(asked.get("page")), across, Math.round((across * height) / width)), headers: shown };
      }
      case "file": {
        if (file.media && asked.get("save") !== "true") {
          return { bytes: file.media.bytes, headers: { "content-type": file.media.type, "cache-control": "no-store" } };
        }
        if (asked.get("save") !== "true" && picture) return { bytes: this.draw(1, picture.width, picture.height), headers: shown };
        const way = `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
        return { bytes: Buffer.from(text ?? "x".repeat(size ?? 1200)), headers: { "content-type": "application/octet-stream", "content-disposition": way } };
      }
      default:
        throw new Refusal("no such request", 404, "not_found");
    }
  }
}

/** As the real one: nothing runs, nothing is loaded, and it stands in no page but ours. */
const LOCKED_PAGE = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; frame-ancestors 'self'; sandbox";

const shown = {
  "content-type": "image/png",
  "cache-control": "private, max-age=3600",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
};
