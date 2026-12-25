import { takesAlong } from "./luggage";

/** Where somebody was reading when they left a chat. */
export interface Place {
  /** The event that the piece at the upper edge begins with. */
  seq: number;
  /** How far that piece began from the edge, and how high it was: at another width it has other lines. */
  top: number;
  height: number;
  /** The newest event there was. */
  last: number;
}

/** Of those who were reading above. A chat that was left at its end opens at its end. Lives as long as the page. */
const places: Map<string, Place> = new Map(takesAlong("places", () => [...places]));

export const placeIn = (chatId: string): Place | undefined => places.get(chatId);

export function keepPlace(chatId: string, place: Place | undefined) {
  if (place) places.set(chatId, place);
  else places.delete(chatId);
}
