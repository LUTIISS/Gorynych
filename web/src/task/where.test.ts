import { expect, test } from "vitest";
import type { Project, Task, Tree } from "@/api/types";
import { branchFor, placeOfTask } from "./where";

const project = (id: string, path: string) => ({ id, path, name: id }) as Project;
const task = (more: Partial<Task>) => ({ projectId: "site", trees: [], ...more }) as unknown as Task;
const copy = (branch: string) => ({ branch }) as Tree;
const projects = [project("redesign", "/p/site-redesign"), project("site", "/p/site")];

test("a task goes on where its working copy lies, and that may be a project of its own", () => {
  expect(placeOfTask(task({}), projects)).toEqual({ projectId: "site", folder: undefined });
  expect(placeOfTask(task({ trees: ["/p/site-trees/12-link"] }), projects)).toEqual({ projectId: "site", folder: "/p/site-trees/12-link" });
  expect(placeOfTask(task({ trees: ["/p/site-redesign"] }), projects)).toEqual({ projectId: "redesign" });
  // Its branch lies in the folder of the project itself.
  expect(placeOfTask(task({ trees: ["/p/site-redesign", "/p/site"] }), projects)).toEqual({ projectId: "site" });
  expect(placeOfTask(task({ projectId: undefined }), projects)).toEqual({ projectId: undefined, folder: undefined });
});

test("the branch of a task has its number and the first words of its title, in Latin letters and as the others here", () => {
  const name = (title: string, copies: Tree[] = []) => branchFor({ number: 2368, title }, copies);
  expect(name("Rethink Specialized Reports")).toBe("2368-rethink-specialized-reports");
  expect(name("Подложка вкладки растягивается в Safari")).toBe("2368-podlozhka-vkladki-rastyagivaetsya");
  expect(name("Don’t lose the café's menu: $$$")).toBe("2368-dont-lose-the-cafes-menu");
  expect(name("Срочно!!!")).toBe("2368-srochno");
  expect(name("🙂")).toBe("2368");
  expect(name("Fix it", [copy("main"), copy("feature/1-a"), copy("feature/2-b"), copy("fix/3-c")])).toBe("feature/2368-fix-it");
  expect(name("Fix it", [copy("main"), copy("feature/1-a")])).toBe("2368-fix-it");
});
