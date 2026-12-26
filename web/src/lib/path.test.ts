import { expect, it } from "vitest";
import { pathWithin, shortPath } from "./path";

it("leaves out what is the same everywhere", () => {
  expect(shortPath("/Users/you/Projects/site")).toBe("~/Projects/site");
  expect(shortPath("/Volumes/work/site")).toBe("/Volumes/work/site");
});

it("tells where in a project a folder is", () => {
  const project = "/Users/you/Projects/site";
  expect(pathWithin(project, project)).toBeUndefined();
  expect(pathWithin(`${project}/apps/web`, project)).toBe("apps/web");
  expect(pathWithin("/Users/you/Projects/site-two", project)).toBe("~/Projects/site-two");
});
