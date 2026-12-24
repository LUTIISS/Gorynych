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

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface Options {
  body?: unknown;
  /** Instead of a body: what was recorded, as it is. */
  sound?: Blob;
  timeout?: number;
  /** Calls the request off when nobody needs the answer any more. */
  signal?: AbortSignal;
}

let onStranger = () => {};

/** Any request may be the one that finds out that this device has been disconnected. */
export function whenNotConnected(handler: () => void) {
  onStranger = handler;
}

export async function request<T>(
  method: Method,
  path: string,
  { body, sound, timeout = 30_000, signal }: Options = {},
): Promise<T> {
  let status: number;
  let answer: unknown;
  try {
    const response = await fetch(path, {
      method,
      headers:
        method === "GET" ? undefined : { "Content-Type": sound ? "audio/wav" : "application/json", "X-Fugue": "1" },
      body: sound ?? (body === undefined ? undefined : JSON.stringify(body)),
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
    });
    status = response.status;
    answer = parse(await response.text());
  } catch {
    throw new Problem("no_connection", text.problem.noConnection);
  }

  if (status >= 200 && status < 300) return answer as T;
  const refusal = answer as Partial<Refusal> | undefined;
  if (status === 401) onStranger();
  throw new Problem(refusal?.code ?? `http_${status}`, refusal?.problem ?? text.problem.unknown(status));
}

function parse(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}
