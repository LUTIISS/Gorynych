import { describe, expect, it } from "vitest";
import type { FolderList, Project } from "@/api/types";
import { isDrive, nameOf, parentOf, underHome, wayTo } from "./paths";
import { placesOf } from "./places";
import { type Folder, foldersOf, jumpTo, type Levels, treeRows, withFolder } from "./rows";

const home = "/Users/me";
const folder = (path: string, git = false): Folder => ({ name: nameOf(path), path, git });

describe("the way to a folder", () => {
  it("begins at the home folder, also for a drive", () => {
    expect(wayTo(`${home}/Projects/site`, home)).toEqual([home, `${home}/Projects`, `${home}/Projects/site`]);
    expect(wayTo("/Volumes/HDD/archive", home)).toEqual([home, "/Volumes/HDD", "/Volumes/HDD/archive"]);
    expect(wayTo(home, home)).toEqual([home]);
  });

  it("ends somewhere for any path", () => {
    expect(wayTo("/somewhere", home)).toEqual([home, "/somewhere"]);
    expect(parentOf(home, home)).toBeUndefined();
  });

  it("is written as people write it", () => {
    expect(underHome(home, home)).toBe("~");
    expect(underHome(`${home}/Projects`, home)).toBe("~/Projects");
    // Somebody else's folder with a name that begins the same.
    expect(underHome("/Users/melissa", home)).toBe("/Users/melissa");
    expect(underHome("/Volumes/HDD", home)).toBe("/Volumes/HDD");
  });

  it("knows a drive from what lies on it", () => {
    expect([isDrive("/Volumes/HDD"), isDrive("/Volumes/HDD/a"), isDrive(home)]).toEqual([true, false, false]);
  });

  it("joins the letters that the Finder may have cut in two", () => {
    expect(nameOf("/Volumes/HDD/Мой".normalize("NFD"))).toBe("Мой");
  });
});

describe("the folders of an answer", () => {
  const list: FolderList = {
    path: "/Volumes/HDD/site",
    home,
    parent: "/Volumes/HDD",
    folders: [{ name: "src", path: "/Volumes/HDD/site/src", git: false }],
  };

  it("stay under the name of a link that has led to them", () => {
    expect(foldersOf(list, `${home}/link`)).toEqual([folder(`${home}/link/src`)]);
    expect(foldersOf(list)).toEqual([folder("/Volumes/HDD/site/src")]);
  });

  it("keep the drives of the home folder where they are", () => {
    const atHome: FolderList = { path: home, home, folders: [{ name: "Диск HDD", path: "/Volumes/HDD", git: false }] };
    expect(foldersOf(atHome, "/home-by-another-name")[0]!.path).toBe("/Volumes/HDD");
  });

  it("have a place for a hidden one that was gone into by its path", () => {
    const shown = [folder(`${home}/Code`), folder(`${home}/Work`), folder("/Volumes/HDD")];
    const names = (path: string) => withFolder(shown, path).map(({ name }) => name);
    expect(names(`${home}/.config`)).toEqual([".config", "Code", "Work", "HDD"]);
    expect(names(`${home}/Zoo`)).toEqual(["Code", "Work", "Zoo", "HDD"]);
    expect(names("/Volumes/Installer")).toEqual(["Code", "Work", "HDD", "Installer"]);
    expect(withFolder(shown, `${home}/Work`)).toBe(shown);
  });
});

describe("the tree", () => {
  const levels: Levels = {
    [home]: { reading: false, folders: [folder(`${home}/Closed`), folder(`${home}/Projects`), folder(`${home}/Slow`)] },
    [`${home}/Projects`]: { reading: false, folders: [folder(`${home}/Projects/empty`), folder(`${home}/Projects/site`, true)] },
    [`${home}/Projects/empty`]: { reading: false, folders: [] },
    [`${home}/Closed`]: { reading: false, problem: "Нельзя" },
    [`${home}/Slow`]: { reading: true },
  };
  const show = (unfolded: string[], way = [home]) =>
    treeRows(levels, new Set(unfolded.map((name) => `${home}/${name}`)), way).map((row) =>
      row.kind === "folder"
        ? `${"  ".repeat(row.depth - 1)}${row.unfolded === undefined ? "" : row.unfolded ? "- " : "+ "}${row.folder.name} ${row.place}/${row.of}`
        : `${"  ".repeat(row.depth - 1)}(${row.problem ?? row.kind})`,
    );

  it("shows what is inside only under those that are unfolded", () => {
    expect(show([])).toEqual(["+ Closed 1/3", "+ Projects 2/3", "+ Slow 3/3"]);
    expect(show(["Projects"])).toEqual(["+ Closed 1/3", "- Projects 2/3", "  empty 1/2", "  + site 2/2", "+ Slow 3/3"]);
  });

  it("does not show what lies deeper while the folder above is folded", () => {
    expect(show(["Projects/site"])).toEqual(["+ Closed 1/3", "+ Projects 2/3", "+ Slow 3/3"]);
  });

  it("says under the folder that it is being read, or why it cannot be", () => {
    expect(show(["Closed", "Slow"])).toEqual(["- Closed 1/3", "  (Нельзя)", "+ Projects 2/3", "- Slow 3/3", "  (reading)"]);
  });

  it("shows the way to a hidden folder", () => {
    expect(show(["Projects"], [home, `${home}/Projects`, `${home}/Projects/.old`])).toContain("  + .old 1/3");
  });
});

describe("letters", () => {
  const names = ["archive", "Projects", "photos", "Проекты", "Ёлка", "projects-old"];

  it("lead to the next name that begins with them", () => {
    expect(jumpTo(names, -1, "p")).toBe(1);
    expect(jumpTo(names, -1, "ph")).toBe(2);
    expect(jumpTo(names, 0, "projects-")).toBe(5);
    expect(jumpTo(names, 0, "елк")).toBe(4);
    expect(jumpTo(names, 0, "zoo")).toBe(-1);
    expect(jumpTo([], -1, "p")).toBe(-1);
  });

  it("stay where they are while the word still fits", () => {
    expect(jumpTo(names, 1, "pr")).toBe(1);
  });

  it("go round when the same one is pressed again", () => {
    expect([jumpTo(names, 1, "p"), jumpTo(names, 2, "pp"), jumpTo(names, 5, "ppp")]).toEqual([2, 5, 1]);
    // Unless there is such a name.
    expect(jumpTo(["photos", "ppt"], -1, "pp")).toBe(1);
  });
});

describe("places to go to", () => {
  const project = (path: string): Project => ({ id: path, name: nameOf(path), path });
  const atHome = [folder(`${home}/Projects`), { name: "Диск HDD", path: "/Volumes/HDD", git: false }];
  const show = (paths: string[]) => placesOf(home, atHome, paths.map(project)).map(({ kind, name }) => name || kind);

  it("are the home folder, the drives and where most of the projects lie", () => {
    const projects = ["/Volumes/HDD/work/a", `${home}/Projects/b`, `${home}/Projects/c`];
    expect(show(projects)).toEqual(["home", "Диск HDD", "Projects", "work"]);
  });

  it("are not repeated, and a drive that is not connected is left out", () => {
    expect(show([`${home}/site`, "/Volumes/HDD/site", "/Volumes/Gone/work/site"])).toEqual(["home", "Диск HDD"]);
  });

  it("tell two folders of one name apart by their paths", () => {
    expect(show([`${home}/Projects/a`, "/Volumes/HDD/Projects/b"])).toEqual([
      "home",
      "Диск HDD",
      "~/Projects",
      "/Volumes/HDD/Projects",
    ]);
  });

  it("are not too many", () => {
    expect(show(["a", "b", "c", "d", "e", "f", "g"].map((name) => `${home}/${name}/x`))).toHaveLength(2 + 5);
  });
});
