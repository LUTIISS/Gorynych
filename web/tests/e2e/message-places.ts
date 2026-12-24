import type { Place } from "./above-places.ts";
import { openActs, openAnswerActs } from "./message-steps.ts";
import { lanes, messages } from "./steps.ts";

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
];
