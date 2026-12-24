import { list, setSettings, setting, useSetting, yes } from "./settings";
import { createStore } from "./store";

/** Whether the sidebar is folded into a strip of icons, on a screen that has room for it. */
export const collapsed = createStore(false);

export const toggleSidebar = () => collapsed.set(!collapsed.get());

/** Projects whose every chat is shown. Only until the page goes: next time the list is short again. */
export const unfolded = createStore<ReadonlySet<string>>(new Set());

export function showAll(projectId: string, all: boolean) {
  const next = new Set(unfolded.get());
  if (all) next.add(projectId);
  else next.delete(projectId);
  unfolded.set(next);
}

export const useFolded = () => useSetting("folded", list);
export const usePinned = () => useSetting("pinned", list);

function put(name: "folded" | "pinned", ids: string[]) {
  void setSettings({ [name]: ids.length > 0 ? ids : null });
}

export function fold(projectId: string, folds: boolean) {
  const others = setting("folded", list).filter((id) => id !== projectId);
  put("folded", folds ? [...others, projectId] : others);
}

/** All but one, to have only what is worked on in sight. */
export function foldOthers(projectId: string, all: string[]) {
  put("folded", all.filter((id) => id !== projectId));
}

export function pin(projectId: string, pins: boolean) {
  const others = setting("pinned", list).filter((id) => id !== projectId);
  put("pinned", pins ? [...others, projectId] : others);
}

export const useLimitsFolded = () => useSetting("limitsFolded", yes);
export const foldLimits = (folds: boolean) => void setSettings({ limitsFolded: folds ? true : null });
