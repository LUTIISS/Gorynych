import { carry } from "@/api/carry";
import type { Refusal } from "@/api/types";
import { holdsBack } from "@/state/luggage";
import { text } from "@/text";

/** The Mac said no, or could not be reached. The message is ready to show. */
export class Problem extends Error {
  readonly code: string;
  /** In seconds, where it makes no sense to try again before that. */
  readonly wait: number | undefined;

  constructor(code: string, message: string, options?: ErrorOptions & { wait?: number }) {
    super(message, options);
    this.name = "Problem";
    this.code = code;
    this.wait = options?.wait;
  }
}

export function problemText(error: unknown): string {
  return error instanceof Problem ? error.message : text.common.failed;
}

/** No Mac was reached: not this one, or not the one on which the chat lives (src/macs). */
const SILENT = ["no_connection", "away"];

/** The Mac has answered, and the answer is no. Otherwise it could not be reached, and the same may work a moment later. */
export const isRefusal = (error: unknown) => error instanceof Problem && !SILENT.includes(error.code);

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface Options {
  body?: unknown;
  /** Instead of a body: a piece of what is said, as it is. */
  sound?: ArrayBufferView<ArrayBuffer>;
  /** Instead of a body: a file, as it is. It may take minutes and is given up only when nothing moves any more. */
  file?: Blob;
  /** How much of the file has gone, from 0 to 1. */
  onShare?(share: number): void;
  timeout?: number;
  /** Calls the request off when nobody needs the answer any more. */
  signal?: AbortSignal;
  /** The last word of a page that is being closed: it goes out although nobody waits for the answer. */
  farewell?: boolean;
}

/** Says whether a request that the Mac did not let in may go once more. */
type Gate = (status: number, code: string) => Promise<boolean>;

let gate: Gate = async () => false;

/** Any request may be the one that finds out that a face has to be shown first, or that this device is not known any more. */
export function whenHeldBack(handler: Gate) {
  gate = handler;
}

/** Changes that the Mac has not answered yet. Nobody would hear the answer in a page that is loaded anew meanwhile. */
let changing = 0;
holdsBack(() => changing > 0);

export async function request<T>(method: Method, path: string, options: Options = {}): Promise<T> {
  if (method === "GET") return ask<T>(method, path, options);
  changing += 1;
  try {
    return await ask<T>(method, path, options);
  } finally {
    changing -= 1;
  }
}

async function ask<T>(method: Method, path: string, options: Options): Promise<T> {
  let said = await send(method, path, options);
  const { code = "" } = said.answer as Partial<Refusal>;
  const isHeldBack = said.status === 401 || (said.status === 403 && code === "show_face");
  // It was stopped at the door and nothing was done, so any request may be sent again. Whoever has sent it only waits.
  if (isHeldBack && (await gate(said.status, code))) said = await send(method, path, options);

  const { status, answer } = said;
  if (status >= 200 && status < 300) return answer as T;
  const refusal = answer as Partial<Refusal>;
  throw new Problem(refusal.code ?? `http_${status}`, refusal.problem ?? text.problem.unknown(status), { wait: refusal.wait });
}

async function send(
  method: Method,
  path: string,
  { body, sound, file, onShare, timeout = 30_000, signal, farewell }: Options,
): Promise<{ status: number; answer: object }> {
  try {
    if (file) {
      const { status, words } = await carry(path, file, { onShare, signal });
      return { status, answer: understand(words, status) };
    }
    const response = await fetch(path, {
      method,
      headers:
        method === "GET" ? undefined : { "Content-Type": sound ? "application/octet-stream" : "application/json", "X-Gorynych": "1" },
      body: sound ?? (body === undefined ? undefined : JSON.stringify(body)),
      cache: "no-store",
      keepalive: farewell,
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
    });
    return { status: response.status, answer: understand(await response.text(), response.status) };
  } catch (cause) {
    throw new Problem("no_connection", text.problem.noConnection, { cause });
  }
}

function understand(words: string, status: number): object {
  const answer = parse(words);
  // Not the Mac but somebody in between, for example the page where one signs in to the network of a hotel.
  if (status >= 200 && status < 300 && !answer) throw new Error("not an answer of the Mac");
  return answer ?? {};
}

function parse(body: string): object | undefined {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}
