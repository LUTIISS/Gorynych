export interface Where {
  /** The skill. Missing in the list alone. */
  id?: string;
  /** Its text, everything it was, or one version of that. */
  view: "text" | "history" | "version";
  version?: string;
}

const HOME = "/skills";

/** An address may have been written by hand, and a sign of percent alone cannot be read. */
function read(part: string | undefined): string | undefined {
  try {
    return part ? decodeURIComponent(part) : undefined;
  } catch {
    return part;
  }
}

/** `path` as it stands in the address: "/skills/yours%3Aux-copy/history/12". */
export function whereIs(path: string): Where {
  const [id, view, version] = path.slice(HOME.length + 1).split("/");
  const isHistory = view === "history";
  return {
    id: read(id),
    view: isHistory ? (version ? "version" : "history") : "text",
    version: isHistory ? read(version) : undefined,
  };
}

/** With a dot in it the service would take the end of an address for the name of a file: "yours:goal.md". */
const write = (part: string) => encodeURIComponent(part).replaceAll(".", "%2E");

export function skillAddress(id?: string, view: Where["view"] = "text", version?: string): string {
  if (id === undefined) return HOME;
  const own = `${HOME}/${write(id)}`;
  if (view === "text") return own;
  return view === "version" && version ? `${own}/history/${write(version)}` : `${own}/history`;
}
