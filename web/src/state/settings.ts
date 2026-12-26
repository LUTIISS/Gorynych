import { saveSettings } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Settings } from "@/api/types";
import { text } from "@/text";
import { change, data, useData } from "./data";
import { showNotice } from "./notice";
import type { Data } from "./reduce";

/** Makes sense of what is stored. Another version of the page may have written it. */
type Read<T> = (value: unknown) => T;

export const oneOf =
  <T extends string>(all: readonly T[], usual: T): Read<T> =>
  (value) =>
    all.includes(value as T) ? (value as T) : usual;

export const words =
  (usual = ""): Read<string> =>
  (value) =>
    typeof value === "string" ? value : usual;

export const yes: Read<boolean> = (value) => value === true;

/** For what is on until the person switches it off. */
export const unlessNo: Read<boolean> = (value) => value !== false;

const NONE: string[] = [];

/** The same list while nothing has changed, so that it can be selected from the store. */
export const list: Read<string[]> = (value) =>
  Array.isArray(value) && value.every((one) => typeof one === "string") ? value : NONE;

function valueOf({ settings, wanted }: Data, name: string): unknown {
  return name in wanted ? wanted[name] : settings[name];
}

export function useSetting<T>(name: string, read: Read<T>): T {
  return useData((data) => read(valueOf(data, name)));
}

export const setting = <T>(name: string, read: Read<T>): T => read(valueOf(data.get(), name));

/** One after another. Two at once go over two lines, and on a slow one the first may arrive last: the Mac would keep what was given up. */
let before: Promise<unknown> | undefined;

function save(changes: Settings): Promise<unknown> {
  const mine = before ? before.then(() => saveSettings(changes)) : saveSettings(changes);
  const over = mine
    .catch(() => {})
    .finally(() => {
      if (before === over) before = undefined;
    });
  before = over;
  return mine;
}

/** Counts at once, on this device. `null` forgets a setting. If the Mac says no, the old value is back with a notice. */
export async function setSettings(changes: Settings): Promise<boolean> {
  change(({ wanted }) => ({ wanted: { ...wanted, ...changes } }));
  let problem: { error: unknown } | undefined;
  try {
    await save(changes);
  } catch (error) {
    problem = { error };
  }
  change(({ settings, wanted }) => {
    // Changed once more meanwhile: that one is on its way by itself.
    const over = Object.entries(changes).filter(([name, value]) => Object.is(wanted[name], value));
    const left = Object.fromEntries(Object.entries(wanted).filter(([name]) => !over.some(([gone]) => gone === name)));
    // The stream tells the same, but maybe later, and until then the old value would be seen.
    return { wanted: left, settings: problem ? settings : { ...settings, ...Object.fromEntries(over) } };
  });
  if (problem) showNotice(text.setup.failed(problemText(problem.error)));
  return !problem;
}
