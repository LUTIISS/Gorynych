/** From the day before Christmas to the old New Year, as month and day. */
const FROM = [12, 24] as const;
const TO = [1, 14] as const;

/** The year that is being greeted, or nothing for most of the time. By the clock of whoever looks at the page. */
export function seasonOf(now: Date): number | undefined {
  const [year, month, day] = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
  if (month === FROM[0] && day >= FROM[1]) return year + 1;
  if (month === TO[0] && day <= TO[1]) return year;
  return undefined;
}

/** What is put on together with the present. */
export const WORN = ["palette", "companion", "icon"] as const;
export type Worn = Partial<Record<(typeof WORN)[number], unknown>>;

/** The setting `present`: whether the one of this year still lies there, is being tried on, or has been kept or sent back. */
export type Present = { year: number; before?: Worn; isDone?: boolean };

export function readPresent(value: unknown): Present | undefined {
  if (typeof value !== "object" || value === null || !("year" in value) || typeof value.year !== "number") return undefined;
  return value as Present;
}

export type Stage = "closed" | "tried" | "done";
export function stageOf(present: Present | undefined, year: number): Stage {
  if (!present || present.year < year) return "closed";
  return present.isDone ? "done" : "tried";
}
