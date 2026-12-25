import { useLocation } from "wouter";
import { createStore, useStore } from "./store";

/** The lists that can be narrowed, and that one comes back to all day. */
const LISTS = ["/chats", "/board"];

/** What lies over a page for a moment, and the archive, where one goes for one thing. A list is not left like that. */
const PASSING = ["open", "for", "tab"];

/** What was chosen in a list when it was left, as it stands in its address. */
export function keptOf(search: string): string {
  const params = new URLSearchParams(search);
  for (const name of PASSING) params.delete(name);
  return params.size > 0 ? `?${params}` : "";
}

/** By the path of the list. Lives as long as the page. */
const kept = createStore<Readonly<Record<string, string>>>({});

export function keepList(path: string, search: string) {
  if (LISTS.includes(path)) kept.set({ ...kept.get(), [path]: keptOf(search) });
}

/** Where a link to a page leads: into a list as it was left. From the list itself it leads to all of it. */
export function useWayTo(path: string): string {
  const [here] = useLocation();
  const search = useStore(kept, (all) => all[path]);
  return here === path ? path : `${path}${search ?? ""}`;
}
