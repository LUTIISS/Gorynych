import { randomUUID } from "node:crypto";
import type { Attachment, Extent } from "../../src/api/types.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

const LARGEST = 30 * 1024 * 1024;
const LARGEST_COPY = 3 * 1024 * 1024;
const MOST = 10;
/** Up to here a picture is shown as it came, see `keep_file` in crates/core/src/files.rs. */
const FITS = 1_500_000;
const FITS_ACROSS = 2000;

interface Kept {
  file: Attachment;
  bytes: Buffer;
  copy?: Buffer;
  /** The chat it was sent in. */
  chat?: string;
}

/** By the first bytes, because a name can say anything. */
function media(bytes: Buffer): string | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from("\x89PNG\r\n\x1a\n", "latin1"))) return "image/png";
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (bytes.subarray(0, 4).toString("latin1") === "GIF8") return "image/gif";
  return bytes.toString("latin1", 0, 4) + bytes.toString("latin1", 8, 12) === "RIFFWEBP" ? "image/webp" : undefined;
}

/** Safe as the name of a file. */
function plain(name: string): string {
  const safe = name.replace(/[\p{Cc}/\\:<>"]/gu, "-").trim().replace(/^\.+/, "");
  const [, body = safe, end = ""] = /^(.+)(\.[^.]{0,10})$/.exec(safe) ?? [];
  return `${body.slice(0, 80) || word("файл", "file")}${end}`;
}

/** Keeps files as crates/core/src/files.rs does, with the words of its refusals. */
export class Shelf {
  readonly kept = new Map<string, Kept>();

  private at(id: string): Kept {
    const kept = this.kept.get(id);
    if (!kept) throw new Refusal(word("Такого файла больше нет", "This file is gone"));
    return kept;
  }

  /** `POST /api/files`, `POST /api/files/:id/copy` and `DELETE /api/files/:id`. */
  answer(method: string, id: string, asked: URLSearchParams, bytes: Buffer): object {
    if (method === "DELETE") return this.drop(id);
    const [width, height] = ["width", "height"].map((name) => Number(asked.get(name) ?? Number.NaN));
    const extent = width && height ? { width, height } : undefined;
    return id ? this.copy(id, bytes, extent) : this.keep(asked.get("name")!, bytes, extent);
  }

  keep(name: string, bytes: Buffer, extent?: Extent): Attachment {
    if (bytes.length === 0) throw new Refusal(word("Файл пустой", "The file is empty"));
    if (bytes.length > LARGEST) throw new Refusal(word("Файл больше 30 МБ. Напиши путь к нему, если он лежит на этом Mac", "The file is larger than 30 MB. Write its path if it is on this Mac"));
    const fits = extent && Math.max(extent.width, extent.height) <= FITS_ACROSS && bytes.length <= FITS && media(bytes);
    const file: Attachment = { id: randomUUID(), name: plain(name), size: bytes.length, picture: fits ? extent : undefined };
    this.kept.set(file.id, { file, bytes });
    return file;
  }

  private copy(id: string, bytes: Buffer, extent: Extent | undefined): Attachment {
    const kept = this.at(id);
    if (!media(bytes) || bytes.length > LARGEST_COPY || !extent) throw new Refusal(word("Это не картинка", "That is not a picture"));
    if (kept.chat) throw new Refusal(word("Этот файл уже отправлен", "This file has already been sent"));
    kept.copy = bytes;
    kept.file = { ...kept.file, picture: extent };
    return kept.file;
  }

  private drop(id: string): object {
    if (this.kept.get(id)?.chat) throw new Refusal(word("Этот файл уже отправлен", "This file has already been sent"));
    this.kept.delete(id);
    return {};
  }

  /** Before anything is made of a message. */
  look(ids: string[] = []) {
    if (ids.length > MOST) throw new Refusal(word(`К сообщению можно приложить до ${MOST} файлов`, `A message can have up to ${MOST} files`));
    ids.forEach((id) => this.at(id));
  }

  /** From now on they belong to the chat. */
  give(ids: string[] = [], chat: string): Attachment[] | undefined {
    this.look(ids);
    const given = ids.map((id) => {
      const kept = this.at(id);
      if (kept.chat && kept.chat !== chat) throw new Refusal(word("Этот файл уже в другом чате", "This file is already in another chat"));
      kept.chat = chat;
      return kept.file;
    });
    return given.length > 0 ? given : undefined;
  }

  /** `GET /api/files/:id`: what is no picture can only be saved. */
  show(id: string, isSmall: boolean): { bytes: Buffer; headers: Record<string, string> } {
    const { file, bytes, copy } = this.at(id);
    const shown = (isSmall && copy) || bytes;
    const kind = media(shown);
    return {
      bytes: shown,
      headers: {
        "content-type": kind ?? "application/octet-stream",
        "content-disposition": `${kind ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "cache-control": "private, max-age=3600",
      },
    };
  }
}
