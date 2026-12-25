import type { Chat, Project } from "@/api/types";
import { ROOMY } from "@/lib/hooks";
import { collapsed } from "@/state/sidebar";
import { createStore } from "@/state/store";
import { wayTo } from "./rows";
import { face, goTo, keyOf, openFolders, type TreePlace } from "./state";

interface Lying extends TreePlace {
  /** The way to it from the uppermost folder. */
  way: string;
}

/** Where a file lies: in the working copy of the chat, or in a project. Nothing for one that lies anywhere else on the Mac. */
export function lyingAt(path: string, projects: readonly Project[], chat: Chat | undefined): Lying | undefined {
  const wayIn = (folder: string) => (path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : undefined);
  const own = projects.find(({ id }) => id === chat?.projectId);
  if (own && chat?.folder && chat.folder !== own.path) {
    const way = wayIn(chat.folder);
    if (way) return { projectId: own.id, at: chat.folder, way };
  }
  // One project may lie in another.
  const [nearest] = projects.filter((project) => wayIn(project.path)).toSorted((one, other) => other.path.length - one.path.length);
  return nearest && { projectId: nearest.id, way: wayIn(nearest.path)! };
}

/** The file that the tree is to lead to, as soon as its folders are there. */
export const wanted = createStore<{ key: string; way: string } | null>(null);

/** Shows a file among those that lie around it. `beside`: the chat that is open. */
export function showInTree({ way, ...place }: Lying, beside: string | undefined, navigate: (to: string) => void) {
  const key = keyOf(place);
  const hasSidebar = matchMedia(ROOMY).matches;
  // On a page of its own the tree stands beside no chat.
  goTo(place, hasSidebar ? beside : undefined);
  openFolders(key, wayTo(way));
  wanted.set({ key, way });
  if (!hasSidebar) return navigate("/files");
  collapsed.set(false);
  face.set("files");
}
