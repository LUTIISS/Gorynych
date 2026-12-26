/** What somebody has pasted where one looks for things. */
export type Pasted =
  /** The link of a new device: another Gorynych, or this one. */
  | { kind: "mac"; link: string }
  /** A chat by its address, in this Gorynych or in another. */
  | { kind: "chat"; host: string; id: string }
  /** A session at claude.ai/code. By its address nobody can tell whether it runs in the cloud or on somebody's Mac. */
  | { kind: "claude"; id: string; link: string }
  /** A task in the cloud of Codex. */
  | { kind: "codex"; link: string }
  | { kind: "github"; repo: string; number: number; what: "issue" | "pull"; link: string };

function addressOf(words: string): URL | undefined {
  try {
    // Whoever copies from the address bar may have lost the beginning.
    return new URL(/^https?:\/\//.test(words) ? words : `https://${words}`);
  } catch {
    return undefined;
  }
}

/** Undefined for one that is broken: "%" and nothing that belongs to it. */
function decoded(part: string): string | undefined {
  try {
    return decodeURIComponent(part);
  } catch {
    return undefined;
  }
}

/** It opens a door once, so it stands nowhere but in the field: not in the address of the page, and not in its history. */
export const isSecret = (words: string) => readPasted(words)?.kind === "mac";

/** Where a Gorynych can be reached: outside under any name that Tailscale has given it, and on its own Mac under ours. */
const isOfAMac = (host: string) => host.endsWith(".ts.net") || `.${host}`.endsWith(".gorynych.localhost");

/** Undefined for everything that is no link, and for links that say nothing to this app. */
export function readPasted(words: string): Pasted | undefined {
  const url = addressOf(words.trim());
  if (!url?.hostname.includes(".")) return undefined;
  const host = url.hostname.replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  const link = url.href;
  if (parts[0] === "connect" && parts.length === 1 && /^#[0-9a-f]{20,}$/i.test(url.hash)) return { kind: "mac", link };
  const chat = parts[0] === "chat" && parts.length === 2 && isOfAMac(host) ? decoded(parts[1]!) : undefined;
  if (chat) return { kind: "chat", host: url.host, id: chat };
  if (host === "claude.ai" && parts[0] === "code" && /^(session|cse)_\w+$/.test(parts[1] ?? "")) return { kind: "claude", id: parts[1]!, link };
  if (host === "chatgpt.com" && parts[0] === "codex" && parts.length > 1) return { kind: "codex", link };
  const [owner, name, what, number] = parts;
  if (host === "github.com" && (what === "issues" || what === "pull") && /^\d+$/.test(number ?? "")) {
    return { kind: "github", repo: `${owner}/${name}`, number: Number(number), what: what === "pull" ? "pull" : "issue", link: `https://github.com/${owner}/${name}/${what}/${number}` };
  }
  return undefined;
}
