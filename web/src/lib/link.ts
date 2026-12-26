/** The names under which the service is reached from its own Mac, as in apps/server/src/guard.rs. From outside one comes by https. */
const HOME = ["gorynych.localhost", "localhost", "127.0.0.1", "[::1]"];
/** A browser has a name of its own in front of it, another one after each start of the app. */
const isHome = (host: string) => HOME.includes(host) || host.endsWith(`.${HOME[0]}`);

/** The page is open on the Mac itself. There nobody is asked for a face, and the app shows the news. */
export function onThisMac(): boolean {
  const { protocol, hostname } = globalThis.location ?? {};
  return protocol === "http:" && isHome(hostname);
}

/** The code of a connection link, from the whole link or from its end. */
export function codeOfLink(words: string): string | undefined {
  const trimmed = words.trim();
  const code = trimmed.includes("#") ? trimmed.slice(trimmed.indexOf("#") + 1) : trimmed;
  return /^[\w-]{8,}$/.test(code) ? code : undefined;
}

/** Leads into the web, or to somebody's letters, and not to a file of the Mac. */
export const isWebLink = (address: string | undefined): address is string =>
  address !== undefined && /^(https?:\/\/|mailto:)/i.test(address);
