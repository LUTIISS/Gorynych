import { describe, expect, it } from "vitest";
import type { Project } from "@/api/types";
import { contextOf } from "./context";

const project = (more: Partial<Project>): Project => ({ id: "p", name: "site", path: "/Users/me/site", ...more });

describe("what the agents of a project know beside it", () => {
  it("is its own folders and those for all projects, each of them once", () => {
    expect(contextOf(project({}), [])).toEqual([]);
    expect(contextOf(project({ sources: ["/a", "/b"] }), ["/b", "/c"])).toEqual(["/a", "/b", "/c"]);
  });

  it("leaves out what the project does not want, unless it has connected that itself", () => {
    expect(contextOf(project({ unwanted: ["/c"] }), ["/b", "/c"])).toEqual(["/b"]);
    expect(contextOf(project({ sources: ["/c"], unwanted: ["/c"] }), ["/c"])).toEqual(["/c"]);
  });
});
