import { useEffect, useRef } from "react";
import { useRoute } from "wouter";
import { readOpenFolders } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Folders, Project } from "@/api/types";
import { working } from "@/lib/chats";
import { useWhileSeen } from "@/lib/hooks";
import { useData } from "@/state/data";
import { takesAlong } from "@/state/luggage";
import { createStore, useStore } from "@/state/store";
import { seenOf } from "./rows";

/** What the sidebar shows over the whole of its height. */
export type Face = "chats" | "files";

export const face = createStore<Face>(takesAlong("face", (): Face => face.get()) ?? "chats");

/** The folder that somebody goes through: that of a project, or one of its working copies. */
export interface TreePlace {
  projectId: string;
  /** A working copy. Missing for the folder of the project. */
  at?: string;
}

interface Chosen extends TreePlace {
  /** The chat that was open at that moment. Beside another one the tree goes along with the chat again. */
  beside?: string;
}

const chosen = createStore<Chosen | null>(takesAlong("tree", (): Chosen | null => chosen.get()) ?? null);
/** Where the tree was seen last. It stays there when no chat is open. */
const last = createStore<TreePlace | null>(null);

/** Agents work here in the chat that is open, so that is where the files are looked for, also when it was left meanwhile. */
export const follow = (place: TreePlace) => last.set(place);

export const goTo = (place: TreePlace, beside: string | undefined) => chosen.set({ ...place, beside });

/** Where the person has gone, and otherwise where the agents of the chat work that is open. */
export function useTreePlace(): (TreePlace & { project: Project }) | undefined {
  const [, open] = useRoute("/chat/:id");
  const went = useStore(chosen, (value) => value);
  const before = useStore(last, (value) => value);
  const projects = useData((data) => data.projects);
  const chat = useData((data) => data.chats.find(({ id }) => id === open?.id));
  const freshest = useData((data) => data.chats.reduce((one, other) => (one && one.updatedAt >= other.updatedAt ? one : other), data.chats[0])?.projectId);
  const known = (place: TreePlace | null | undefined | false) => {
    const project = place && projects.find(({ id }) => id === place.projectId);
    return project ? { projectId: project.id, at: place.at === project.path ? undefined : place.at, project } : undefined;
  };
  const place =
    known(went && went.beside === open?.id && went) ||
    known(chat && { projectId: chat.projectId, at: chat.folder }) ||
    known(before) ||
    known(freshest !== undefined && { projectId: freshest }) ||
    known(projects[0] && { projectId: projects[0].id });
  const [projectId, at] = [place?.projectId, place?.at];
  useEffect(() => {
    if (projectId !== undefined) last.set({ projectId, at });
  }, [projectId, at]);
  return place;
}

export const keyOf = ({ projectId, at }: TreePlace) => `${projectId} ${at ?? ""}`;

type Opened = Readonly<Record<string, ReadonlySet<string>>>;

/** The folders that are open in each tree, for as long as the page is there. */
const opened = createStore<Opened>({});
const NONE: ReadonlySet<string> = new Set();

export const useOpened = (key: string) => useStore(opened, (all) => all[key] ?? NONE);

export function openFolders(key: string, ways: readonly string[], opens = true) {
  const next = new Set(opened.get()[key]);
  for (const way of ways) {
    if (opens) next.add(way);
    else next.delete(way);
  }
  opened.set({ ...opened.get(), [key]: next });
}

/** What is known of a tree. */
export interface Tree {
  folders: NonNullable<Folders["folders"]>;
  /** The uppermost folder, as the Mac calls it. */
  at: string;
  /** Files that nobody has committed. Missing without git. */
  changed?: number;
}

interface Known extends Partial<Tree> {
  version?: string;
  /** For which folders this version was told. */
  of?: string;
  problem?: string;
}

const known = createStore<Readonly<Record<string, Known>>>({});
const asking = new Map<string, AbortController>();

const put = (key: string, change: Known) => known.set({ ...known.get(), [key]: { ...known.get()[key], ...change } });

/** While the Mac waits for git. */
const SOON = 500;

async function look(place: TreePlace, open: readonly string[]) {
  const key = keyOf(place);
  const of = open.toSorted().join("\n");
  const before = known.get()[key];
  asking.get(key)?.abort();
  const asked = new AbortController();
  asking.set(key, asked);
  try {
    const version = before?.of === of ? before.version : undefined;
    const said = await readOpenFolders(place.projectId, { at: place.at, open, known: version }, asked.signal);
    if (asked.signal.aborted) return;
    put(key, { at: said.at, version: said.version, of, changed: said.changed, problem: undefined, ...(said.folders && { folders: said.folders }) });
    if (said.waits) setTimeout(() => asking.get(key) === asked && void look(place, open), SOON);
  } catch (error) {
    if (!asked.signal.aborted) put(key, { problem: problemText(error) });
  }
}

/** Agents write all the time, so what they do is seen a moment later. git has to look through the whole folder for it. */
const AT_WORK = 2500;
/** What the person does in another program is seen at the latest then, and at once when they come back to this window. */
const AT_REST = 12_000;

/** The tree as it is, for as long as somebody sees it. */
export function useTree(place: TreePlace, open: ReadonlySet<string>): { tree?: Tree; problem?: string; again(): void } {
  const key = keyOf(place);
  const atWork = useData((data) => data.chats.filter((chat) => chat.projectId === place.projectId && working(chat).length > 0).length);
  const seen = seenOf(open);
  const again = () => void look(place, seen);
  useWhileSeen(again, atWork > 0 ? AT_WORK : AT_REST, `${key} ${atWork} ${seen.join("\n")}`);
  const latest = useRef(again);
  latest.current = again;
  useEffect(() => {
    const now = () => latest.current();
    window.addEventListener("focus", now);
    return () => window.removeEventListener("focus", now);
  }, []);
  const { folders, at, changed, problem } = useStore(known, (all) => all[key] ?? EMPTY);
  return { tree: folders && at !== undefined ? { folders, at, changed } : undefined, problem, again };
}

const EMPTY: Known = {};
