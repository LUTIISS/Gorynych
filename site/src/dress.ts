const known = new WeakMap<Element, Map<string, string>>();

/** Whether this is something new for the element. Most of what is painted is the same as a moment ago. */
export function isNew(element: Element, name: string, value: string): boolean {
  let worn = known.get(element);
  if (!worn) known.set(element, (worn = new Map()));
  if (worn.get(name) === value) return false;
  worn.set(name, value);
  return true;
}

export function dress(element: HTMLElement, name: string, value: string) {
  if (isNew(element, name, value)) element.style.setProperty(name, value);
}

/** What cannot be seen is not painted either. */
export function fade(element: HTMLElement, opacity: number) {
  dress(element, "opacity", opacity >= 0.995 ? "" : opacity.toFixed(3));
  dress(element, "visibility", opacity > 0.004 ? "visible" : "hidden");
}

export const find = <T extends Element = HTMLElement>(root: ParentNode, selector: string): T => {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`nothing at ${selector}`);
  return found;
};
