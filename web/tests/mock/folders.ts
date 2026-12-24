import type { FolderList } from "../../src/api/types.ts";
import { word } from "./language.ts";

/** By path. A folder that is in a list and not here is one that macOS does not let us into. */
type Folders = Record<string, FolderList>;

const HOME = "/Users/me";

/** People write a path as in a terminal, and the real core understands it (apps/server/src/folders.rs). */
function asWritten(written: string): string {
  const path = written.trim().replace(/^["']+|["']+$/g, "").replaceAll("\\ ", " ");
  const full = path.startsWith("~") ? `${HOME}/${path.slice(1).replace(/^\/+/, "")}` : path.startsWith("/") ? path : `${HOME}/${path}`;
  return full.replace(/(?<=.)\/+$/, "");
}

/** What is inside, or why nobody may know it, in the words of the real core. */
export function lookInto(folders: Folders, written: string | null): FolderList | { problem: string } {
  const path = written === null ? HOME : asWritten(written);
  const list = folders[path];
  if (list) return list;
  if (!path.startsWith(`${HOME}/`) && !path.startsWith("/Volumes/")) {
    return {
      problem: word(`Показываю только папки внутри ${HOME} и на дисках`, `Only folders inside ${HOME} and on drives are shown`),
    };
  }
  const isThere = Object.values(folders).some((one) => one.folders.some((folder) => folder.path === path));
  return {
    problem: isThere
      ? word(
          "macOS не пускает Горыныча в эту папку. Разреши доступ в настройках: «Конфиденциальность и безопасность», «Файлы и папки»",
          "macOS does not let Gorynych into this folder. Allow it here: System Settings, Privacy & Security, Files & Folders",
        )
      : word("Такой папки нет", "There is no such folder"),
  };
}

/** By pieces of the name, projects first. */
export function findFolders(folders: Folders, asked: string): FolderList {
  const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
  const all = new Map(Object.values(folders).flatMap((list) => list.folders.map((folder) => [folder.path, folder] as const)));
  const isDrive = (path: string) => /^\/Volumes\/[^/]+$/.test(path);
  const found = [...all.values()].filter(
    ({ name, path }) => !isDrive(path) && words.every((word) => name.toLowerCase().includes(word)),
  );
  return {
    path: HOME,
    home: HOME,
    folders: words.length === 0 ? [] : found.toSorted((a, b) => Number(b.git) - Number(a.git)).slice(0, 40),
  };
}

/** A list of a folder, made of the names inside. A project is written with "*" at its end. */
export function folderWith(path: string, names: string[]): FolderList {
  const parent = path.slice(0, path.lastIndexOf("/"));
  return {
    path,
    home: HOME,
    parent: parent === "/Volumes" ? HOME : parent,
    folders: names.map((name) => {
      const git = name.endsWith("*");
      const real = git ? name.slice(0, -1) : name;
      return { name: real, path: `${path}/${real}`, git };
    }),
  };
}

const projects = `${HOME}/Projects`;

/** What lies inside of the projects, for those who walk further than the list of them. */
export const deeper: Folders = Object.fromEntries(
  [
    folderWith(`${HOME}/Movies`, []),
    folderWith(`${projects}/gorynych`, ["apps", "crates", "docs", "packaging", "scripts", "web"]),
    folderWith(`${projects}/gorynych/web`, ["public", "src", "tests"]),
    folderWith(`${projects}/gorynych/web/src`, ["api", "components", "dialogs", "lib", "screens", "shell", "state", "thread"]),
    folderWith(`${projects}/gorynych/web/src/components`, ["ui"]),
    folderWith(`${projects}/recipes`, ["pages", "photos"]),
    folderWith(`${projects}/studio-site`, ["content", "public", "src"]),
    folderWith(`${projects}/video-editor`, ["apps", "packages"]),
  ].map((list) => [list.path, list]),
);
