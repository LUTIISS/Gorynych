/** An address that every machine takes for itself: on a phone it leads to the phone, not to the Mac. */
export function isOnlyForThisMac(link: string): boolean {
  const { hostname } = new URL(link);
  return hostname.endsWith(".localhost") || ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

/** The code of a connection link, from the whole link or from its end. */
export function codeOfLink(words: string): string | undefined {
  const trimmed = words.trim();
  const code = trimmed.includes("#") ? trimmed.slice(trimmed.indexOf("#") + 1) : trimmed;
  return /^[\w-]{8,}$/.test(code) ? code : undefined;
}
