import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { BACK_TAB, type Combo, comboOf, type ShortcutId, shortcuts } from "@/lib/keys";
import { setSettings, setting, useSetting } from "./settings";
import { createStore } from "./store";

type Chosen = Record<string, Combo>;

const NOTHING: Chosen = {};

/** The setting `keys`: only what the person has changed. */
function readKeys(value: unknown): Chosen {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return NOTHING;
  return Object.values(value).every((combo) => typeof combo === "string") ? (value as Chosen) : NOTHING;
}

const usual = new Map(shortcuts.map((shortcut) => [shortcut.id, shortcut]));

function keysIn(chosen: Chosen, id: ShortcutId): Combo {
  const shortcut = usual.get(id)!;
  return (shortcut.app ? undefined : chosen[id]) ?? shortcut.usual;
}

export const keysOf = (id: ShortcutId): Combo => keysIn(setting("keys", readKeys), id);

export function useKeysOf(): (id: ShortcutId) => Combo {
  const chosen = useSetting("keys", readKeys);
  return useCallback((id) => keysIn(chosen, id), [chosen]);
}

export const useAnyChanged = () => Object.keys(useSetting("keys", readKeys)).length > 0;

export function setKeys(id: ShortcutId, combo: Combo) {
  const { [id]: _before, ...others } = setting("keys", readKeys);
  const next = combo === usual.get(id)!.usual ? others : { ...others, [id]: combo };
  void setSettings({ keys: Object.keys(next).length > 0 ? next : null });
}

export const forgetKeys = () => void setSettings({ keys: null });

/** Some act differently while the keys are held, so they are told what was pressed. From the search nothing is. */
type Act = (event?: KeyboardEvent) => void;

interface Handler {
  run: Act;
}

/** Who can do what right now. The last one who has come is asked: a dialog before the page under it. */
const handlers = createStore<ReadonlyMap<ShortcutId, readonly Handler[]>>(new Map());

export const canDo = handlers;

function put(id: ShortcutId, change: (held: readonly Handler[]) => readonly Handler[]) {
  handlers.set(new Map(handlers.get()).set(id, change(handlers.get().get(id) ?? [])));
}

/**
 * Says what a shortcut does while this component is on the page. Undefined when it can do nothing at the moment: then
 * the keys do what they do in the browser.
 */
export function useShortcut(id: ShortcutId, run: Act | undefined) {
  const latest = useRef(run);
  useLayoutEffect(() => {
    latest.current = run;
  });
  const able = run !== undefined;
  useEffect(() => {
    if (!able) return;
    const handler: Handler = { run: (event) => latest.current?.(event) };
    put(id, (held) => [...held, handler]);
    return () => put(id, (held) => held.filter((other) => other !== handler));
  }, [id, able]);
}

export const doIt = (id: ShortcutId, event?: KeyboardEvent) => handlers.get().get(id)?.at(-1)?.run(event);

const COVERS = "[role=dialog]:not([data-drawer]), [role=alertdialog], [role=menu], [role=listbox]";

/**
 * Something lies over the page and wants an answer. Only the search may be called from there, and it decides by itself.
 * The sidebar that has slid over a narrow page asks nothing, and the keys lead on from it.
 */
export const isCovered = () => document.querySelector(`[data-state=open]:is(${COVERS})`) !== null;

/** Held down, these two go on. All others would do the same thing over and over. */
const goOn: readonly ShortcutId[] = ["next-chat", "previous-chat"];

export function watchShortcuts() {
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    const combo = comboOf(event);
    // The message takes this one by itself. Everywhere else it leads back through the page.
    if (!combo || combo === BACK_TAB) return;
    const found = shortcuts.find(({ id, app, everywhere }) => !app && !everywhere && keysOf(id) === combo);
    if (!found || !handlers.get().get(found.id)?.length) return;
    // Nor does the browser do anything of its own with these keys then, like offering a bookmark.
    event.preventDefault();
    if (found.id !== "search" && isCovered()) return;
    if (!event.repeat || goOn.includes(found.id)) doIt(found.id, event);
  });
}
