import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { icons } from "./look";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const names = (path: string, kind: string) =>
  readdirSync(new URL(path, root)).flatMap((file) => (file.endsWith(kind) ? [file.slice(0, -kind.length)] : [])).toSorted();

/** Without the usual one, which is in the bundle of the app and at the old places of the page. */
const others = icons.filter((icon) => icon !== "heads").toSorted();

describe("the icons that can be chosen", () => {
  it("are there for the settings, for a phone and for the Dock, and no other files lie beside them", () => {
    expect(names("web/public/icons/choice/", ".svg")).toEqual([...icons].toSorted());
    expect(names("web/public/icons/choice/", ".png")).toEqual(others);
    expect(names("apps/mac/icons/dock/", ".png")).toEqual(others);
  });

  it("are the drawings of packaging/icons, and the app knows each by its name", () => {
    const app = read("apps/mac/src/dock.rs");
    for (const icon of others) {
      expect(read(`web/public/icons/choice/${icon}.svg`)).toBe(read(`packaging/icons/choice/${icon}.svg`));
      expect(app).toContain(`"${icon}" => include_bytes!("../icons/dock/${icon}.png")`);
    }
    expect(read("web/public/icons/choice/heads.svg")).toBe(read("packaging/icons/mark.svg"));
  });
});
