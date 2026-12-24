import { unlessNo, useSetting } from "@/state/settings";
import { text } from "@/text";

/** Ours, until the person has some of their own. */
export const FIRST: string[] = [...text.bubbles.first];

/** The person's own set. Until it is changed there are a few to begin with, and an empty list is an empty list. */
export const readBubbles = (value: unknown): string[] =>
  Array.isArray(value) && value.every((one) => typeof one === "string") ? value : FIRST;

export const useBubbles = () => useSetting("bubbles", readBubbles);
export const useSuggest = () => useSetting("suggest", unlessNo);
