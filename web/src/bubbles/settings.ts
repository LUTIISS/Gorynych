import { useSetting } from "@/state/settings";
import { text } from "@/text";

const FIRST: string[] = [...text.bubbles.first];

/** The person's own set. Until it is changed there are a few to begin with, and an empty list is an empty list. */
export const readBubbles = (value: unknown): string[] =>
  Array.isArray(value) && value.every((one) => typeof one === "string") ? value : FIRST;

/** On unless it was switched off. */
export const readSuggest = (value: unknown): boolean => value !== false;

export const useBubbles = () => useSetting("bubbles", readBubbles);
export const useSuggest = () => useSetting("suggest", readSuggest);
