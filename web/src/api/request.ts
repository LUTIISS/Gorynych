import type { Refusal } from "@/api/types";
import { text } from "@/text";

/** The Mac said no, or could not be reached. The message is ready to show. */
export class Problem extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "Problem";
    this.code = code;
  }
}

export function problemText(error: unknown): string {
  return error instanceof Problem ? error.message : text.common.failed;
}

/** The Mac has answered, and the answer is no. Otherwise it could not be reached, and the same may work a moment later. */
export const isRefusal = (error: unknown) => error instanceof Problem && error.code !== "no_connection";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface Options {
  body?: unknown;
  /** Instead of a body: what was recorded, as it is. */
  sound?: Blob;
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

export async function request<T>(method: Method, path: string, options: Options = {}): Promise<T> {
  let said = await send(method, path, options);
  const { code = "" } = said.answer as Partial<Refusal>;
  const isHeldBack = said.status === 401 || (said.status === 403 && code === "show_face");
  // It was stopped at the door and nothing was done, so any request may be sent again. Whoever has sent it only waits.
  if (isHeldBack && (await gate(said.status, code))) said = await send(method, path, options);

  const { status, answer } = said;
  if (status >= 200 && status < 300) return answer as T;
  const refusal = answer as Partial<Refusal>;
  throw new Problem(refusal.code ?? `http_${status}`, refusal.problem ?? text.problem.unknown(status));
}

async function send(
  method: Method,
  path: string,
  { body, sound, timeout = 30_000, signal, farewell }: Options,
): Promise<{ status: number; answer: object }> {
  try {
    const response = await fetch(path, {
      method,
      headers:
        method === "GET" ? undefined : { "Content-Type": sound ? "audio/wav" : "application/json", "X-Fugue": "1" },
      body: sound ?? (body === undefined ? undefined : JSON.stringify(body)),
      cache: "no-store",
      keepalive: farewell,
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
    });
    const answer = parse(await response.text());
    // Not the Mac but somebody in between, for example the page where one signs in to the network of a hotel.
    if (response.ok && !answer) throw new Error("not an answer of the Mac");
    return { status: response.status, answer: answer ?? {} };
  } catch {
    throw new Problem("no_connection", text.problem.noConnection);
  }
}

function parse(body: string): object | undefined {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}
