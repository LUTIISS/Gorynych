import { word } from "../mock/language.ts";
import type { Place } from "./above-places.ts";
import { arrows, change, changeField, openActs, openAnswerActs } from "./message-steps.ts";
import { expect } from "./setup.ts";
import { lanes, messages, sendButton } from "./steps.ts";

/** What can be done with what was said, for the checks that go through all pages. */
export const messagePlaces = (): Place[] => [
  {
    name: "what can be done with an answer",
    path: "/chat/safari",
    act: (page) => openAnswerActs(page, "Claude", lanes(page, "Claude").first()),
    part: "[role=menu]",
  },
  {
    name: "what can be done with a message",
    path: "/chat/safari",
    act: (page) => openActs(page, messages(page).first()),
    part: "[role=menu]",
  },
  {
    name: "a message that is being changed",
    path: "/chat/safari",
    async act(page) {
      await change(page, messages(page).first());
      await page.getByRole("button", { name: word(/^Какие файлы вернутся/, /^Which files go back/) }).click();
    },
  },
  {
    name: "another version of a chat, while somebody is at work in the last one",
    path: "/chat/safari",
    async act(page) {
      await change(page);
      await changeField(page).fill(word("Лучше наоборот", "Better the other way round"));
      await sendButton(page).first().click();
      const versions = arrows(page, word("Варианты сообщения", "Versions of the message"));
      await versions.getByRole("button", { name: word("Предыдущий вариант", "Previous version") }).click();
      await expect(versions).toContainText(word("1 из 2", "1 of 2"));
    },
  },
];
