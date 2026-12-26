import { readFileSync } from "node:fs";

/** What a guest may do, out of the very lists of the real service: a page that asks for more fails here as it would there. */
const source = readFileSync(new URL("../../../apps/server/src/visits.rs", import.meta.url), "utf8");
const list = (name: string) => {
  const from = source.indexOf(`const ${name}:`);
  if (from < 0) throw new Error(`visits.rs has no ${name} any more`);
  return source.slice(from, source.indexOf("];", from));
};
const words = (name: string) => [...list(name).matchAll(/"([^"]+)"/g)].map(([, word]) => word!);
const pattern = (path: string) => new RegExp(`^/api${path.replaceAll(".", "\\.").replaceAll("*", "[^/]+")}$`);

const MAY = [...list("FOR_A_GUEST").matchAll(/Method::(\w+), "([^"]+)"/g)].map(([, method, path]) => ({ method, path: pattern(path!) }));
const NOT_SEEN = words("NOT_TO_BE_SEEN").map(pattern);
const LOOKS = new Set(words("LOOKS"));

export function mayAsGuest(method: string, path: string, body: unknown): boolean {
  if (method === "GET") return !NOT_SEEN.some((one) => one.test(path));
  if (!MAY.some((one) => one.method === method && one.path.test(path))) return false;
  return path !== "/api/settings" || Object.keys(body ?? {}).every((name) => LOOKS.has(name) || name.startsWith("overviewOut:"));
}
