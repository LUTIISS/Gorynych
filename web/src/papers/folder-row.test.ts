import { beforeEach, describe, expect, it } from "vitest";
import type { PaperInside } from "@/api/types";
import { choose, keepPlace, lay, leafTo, paperAt, putAway } from "./desk";
import { rowIn } from "./folder-row";

const FOLDER = "/work/trip";
const of = (name: string, kind: PaperInside["entries"][number]["kind"] = "picture") => ({ name, kind, path: `${FOLDER}/${name}` });
const inside: PaperInside = { entries: [of("raw", "folder"), of("1.jpg"), of("2.jpg"), of("notes.md", "markdown"), of("10.jpg")] };

describe("the files of a folder", () => {
  it("stand in the order of the folder, and folders are none of them", () => {
    const row = rowIn(inside, `${FOLDER}/2.jpg`, "c1")!;
    expect([row.at, row.all]).toEqual([2, 4]);
    expect(row.previous).toEqual({ path: `${FOLDER}/1.jpg`, name: "1.jpg", kind: "picture", whose: "c1", fromFolder: true });
    expect(row.next?.name).toBe("notes.md");
  });

  it("end at both ends, and those that are not listed any more are counted", () => {
    expect(rowIn(inside, `${FOLDER}/1.jpg`, "c1")?.previous).toBeUndefined();
    const last = rowIn({ ...inside, more: 300 }, `${FOLDER}/10.jpg`, "c1");
    expect([last?.at, last?.all, last?.next]).toEqual([4, 304, undefined]);
  });

  it("lead nowhere from a file that is alone there, or that is not there", () => {
    expect(rowIn({ entries: [of("raw", "folder"), of("1.jpg")] }, `${FOLDER}/1.jpg`, "c1")).toBeUndefined();
    expect(rowIn(inside, `${FOLDER}/3.jpg`, "c1")).toBeUndefined();
  });

  it("are found by a name with й, however the disk has written it", () => {
    const name = "герой.jpg";
    const row = rowIn({ entries: [of("1.jpg"), of(name.normalize("NFD"))] }, `${FOLDER}/${name.normalize("NFC")}`, "c1");
    expect(row?.at).toBe(2);
  });
});

describe("whoever leafs", () => {
  const paper = (name: string) => ({ ...of(name), fromFolder: true });
  const names = () => ["raw", "1.jpg", "2.jpg", "10.jpg"].filter((name) => paperAt("c1", `${FOLDER}/${name}`));

  beforeEach(() => {
    for (const name of ["raw", "1.jpg", "2.jpg", "10.jpg"]) putAway("c1", `${FOLDER}/${name}`);
    lay("c1", of("raw", "folder"));
    lay("c1", paper("1.jpg"));
  });

  it("does not leave a file behind for each step", () => {
    leafTo("c1", paper("2.jpg"));
    leafTo("c1", paper("10.jpg"));
    expect(names()).toEqual(["raw", "10.jpg"]);
  });

  it("finds one that was open already as it was read, and does not have it twice", () => {
    lay("c1", paper("2.jpg"));
    keepPlace("c1", `${FOLDER}/2.jpg`, { page: 3, part: 0 });
    choose("c1", `${FOLDER}/1.jpg`);
    leafTo("c1", paper("2.jpg"));
    expect(names()).toEqual(["raw", "2.jpg"]);
    expect(paperAt("c1", `${FOLDER}/2.jpg`)?.place?.page).toBe(3);
  });
});
