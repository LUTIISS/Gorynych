/**
 * A random name for one action. `crypto.randomUUID` is missing when the page is opened by the Mac's address in the
 * local network, because that is not a secure context; `getRandomValues` works everywhere.
 */
export function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
