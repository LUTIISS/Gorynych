/** The names under which the service is reached from its own Mac, as in apps/server/src/guard.rs. From outside one comes by https. */
const HOME = ["gorynych.localhost", "localhost", "127.0.0.1", "[::1]"];
/** A browser has a name of its own in front of it, another one after each start of the app. */
const isHome = (host: string) => HOME.includes(host) || host.endsWith(`.${HOME[0]}`);

/** The page is open on the Mac itself. There nobody is asked for a face, and the app shows the news. */
export function onThisMac(): boolean {
  const { protocol, hostname } = globalThis.location ?? {};
  return protocol === "http:" && isHome(hostname);
}

/** The page is open on another device in the network at home (`near.rs` in apps/server). Away from there its address leads nowhere. */
export const inTheHomeNetwork = (): boolean => (globalThis.location?.hostname ?? "").endsWith(".local");

/** The code of a connection link, from the whole link or from its end. */
export function codeOfLink(words: string): string | undefined {
  const trimmed = words.trim();
  const code = trimmed.includes("#") ? trimmed.slice(trimmed.indexOf("#") + 1) : trimmed;
  return /^[\w-]{8,}$/.test(code) ? code : undefined;
}

/** Names that agents give to files, and that are names of countries as well: `main.rs`, `README.md`, `run.sh`. */
const FILES = /^[^/]+\.(md|rs|py|sh|pl|so|cc|ml|ps|mk|zip|mov|app|java|bz)$/i;

/**
 * What stands behind a link that calls itself by another address: `github.com/good` may lead anywhere, and the window of the app has no line
 * at its edge that says where to. Nothing for a link that is called by some words.
 */
export function leadsElsewhere(called: string, href: string): string | undefined {
  const name = called.trim();
  const said = /^(?:https?:\/\/)?((?:[\p{L}\p{N}_-]+\.)+[\p{L}]{2,})(?=$|[/:?#])/iu.exec(name)?.[1];
  if (said === undefined || FILES.test(name) || !URL.canParse(href)) return undefined;
  const plain = (host: string) => host.toLowerCase().replace(/^www\./, "");
  const { host, hostname } = new URL(href);
  // As the browser writes it, so that letters which only look like others are seen as what they are.
  const meant = URL.canParse(`https://${said}`) ? new URL(`https://${said}`).hostname : said;
  // A letter to somebody has no such place.
  return host === "" || plain(hostname) === plain(meant) ? undefined : host;
}

/** Leads into the web, or to somebody's letters, and not to a file of the Mac. */
export const isWebLink = (address: string | undefined): address is string =>
  address !== undefined && /^(https?:\/\/|mailto:)/i.test(address);
