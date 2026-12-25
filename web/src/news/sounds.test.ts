import { readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { describe, expect, it } from "vitest";
import { noticeKinds } from "@/settings/notices";
import { files, isToldOf, keyOf, sounds } from "./sounds";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const FOLDER = "web/src/news/sounds/";

describe("the sounds of the notices", () => {
  it("are the same on the page and in the app on the Mac, and no other files lie beside them", () => {
    const names = sounds.map((sound) => basename(files[sound]));
    expect(readdirSync(new URL(FOLDER, root)).toSorted()).toEqual(names.toSorted());
    const mac = read("apps/server/src/news.rs");
    for (const [place, sound] of sounds.entries()) {
      const kind = `Self::${sound[0]!.toUpperCase()}${sound.slice(1)}`;
      expect(mac).toContain(`${kind} => "${names[place]}"`);
      expect(mac).toContain(`${kind} => "${keyOf[sound]}"`);
    }
    // In the bundle macOS looks for them by their names.
    expect(read("packaging/macos/bundle.sh")).toContain(`${FOLDER}*.wav "$app/Contents/Resources/"`);
  });

  it("are for what the person is told of: without a notice there is no sound", () => {
    const heard = noticeKinds.map((kind) => sounds.filter((sound) => isToldOf(sound, kind)));
    expect(heard).toEqual([["asks", "ready", "wrong"], ["asks"], []]);
  });
});
