import { word } from "../mock/language.ts";
import type { Place } from "./above-places.ts";
import { filesDialog, layMany, wantsFiles, wantsFilesOfWay } from "./before-steps.ts";
import { act, arrows, change, changeField, openActs } from "./message-steps.ts";
import { expect } from "./setup.ts";
import { messages, sendButton } from "./steps.ts";

/** Everywhere where files go back, for the checks that go through all pages. */
export const beforePlaces = (): Place[] => [
  {
    name: "files that go back with a message",
    path: "/chat/safari",
    before: (core) => layMany(core),
    async act(page) {
      await change(page, messages(page).first());
      await wantsFiles(page).check();
      await expect(page.getByRole("button", { name: word("Вернуть 4 файла и отправить", "Put back 4 files and send") })).toBeVisible();
    },
  },
  {
    name: "files alone that go back",
    path: "/chat/safari",
    before: (core) => layMany(core),
    async act(page) {
      await openActs(page, messages(page).first());
      await act(page, word("Вернуть файлы", "Put files back")).click();
      await expect(filesDialog(page).getByRole("checkbox")).toHaveCount(6);
    },
    part: "[role=dialog]",
  },
  {
    name: "why files cannot go back",
    path: "/chat/safari?open=files-back&for=1",
    before: (core) => void core.before.lists.set("safari", { no: "branch", files: [] }),
    act: (page) => expect(filesDialog(page)).toContainText(word("другая ветка", "Another branch")),
    part: "[role=dialog]",
  },
  {
    name: "files that went back, in the chat",
    path: "/chat/safari",
    before(core) {
      core.store("safari", { kind: "returned", files: ["src/limits-tabs.tsx", "src/tabs/highlight.css"], more: 4, stayed: ["shots/tabs.mov"], moment: "1" });
    },
    act: (page) => page.getByRole("button", { name: word(/^6 файлов вернулись/, /^6 files were put back/) }).click(),
  },
  {
    name: "an older version that can have its files back",
    path: "/chat/safari",
    before: (core) => layMany(core),
    async act(page) {
      await change(page);
      await changeField(page).fill(word("Лучше наоборот", "Better the other way round"));
      await sendButton(page).first().click();
      const versions = arrows(page, word("Варианты сообщения", "Versions of the message"));
      await versions.getByRole("button", { name: word("Предыдущий вариант", "Previous version") }).click();
      await expect(wantsFilesOfWay(page)).toBeVisible();
    },
  },
];
