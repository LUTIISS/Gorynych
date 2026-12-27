import { dress, fade, find } from "./dress.ts";
import type { Face } from "./layout.ts";

/** Makes an element out of a part that the build has cut out of the app. */
export function piece(html: string): HTMLElement {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  return holder.firstElementChild as HTMLElement;
}

/** The window shows a real interface that does nothing here, so neither the keyboard nor a reader goes into it. */
export function seal(one: HTMLElement, isSealed = true) {
  one.inert = isSealed;
  if (isSealed) one.setAttribute("aria-hidden", "true");
  else one.removeAttribute("aria-hidden");
}

/** The same for everything in there but these, which can be pressed. What leads to them stays open as well. */
export function sealAllBut(within: ParentNode, these: readonly Element[]) {
  for (const one of within.children) {
    if (!(one instanceof HTMLElement)) continue;
    const leadsThere = these.some((other) => one.contains(other));
    seal(one, !leadsThere);
    if (leadsThere && !these.includes(one)) sealAllBut(one, these);
  }
}

/** One taken page of the app in a place of its own, so that its styles and those of the site do not meet. */
export class Screen {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;

  constructor(host: HTMLElement) {
    this.host = host;
    // An older browser has left the template alone.
    const template = host.querySelector("template");
    if (template) {
      host.attachShadow({ mode: "open" }).append(template.content);
      template.remove();
    }
    this.root = host.shadowRoot!;
    for (const one of this.all<HTMLElement>("[data-scroll]")) {
      [one.scrollLeft, one.scrollTop] = one.dataset.scroll!.split(" ").map(Number) as [number, number];
    }
  }

  get face(): Face {
    return this.host.dataset.face as Face;
  }

  /** Another page with the same styles, over this one and under those that were made before. */
  beside(html: string): Screen {
    const host = this.host.cloneNode() as HTMLElement;
    host.removeAttribute("data-quiet");
    host.style.cssText = "";
    seal(host);
    const body = document.createElement("div");
    body.className = "body";
    body.innerHTML = html;
    host.attachShadow({ mode: "open" }).append(find(this.root, "style").cloneNode(true), body);
    this.host.after(host);
    const screen = new Screen(host);
    screen.show(0);
    return screen;
  }

  part<T extends HTMLElement = HTMLElement>(name: string): T {
    return find<T>(this.root, `[data-part="${name}"]`);
  }

  parts(name: string): HTMLElement[] {
    return this.all<HTMLElement>(`[data-part="${name}"]`);
  }

  all<T extends Element>(selector: string): T[] {
    return [...this.root.querySelectorAll<T>(selector)];
  }

  show(opacity: number) {
    fade(this.host, opacity);
    // A part that is made visible on its own would be there even then.
    this.host.toggleAttribute("data-off", opacity <= 0.004);
  }

  /** `scale` is the size compared with the real one, and `x` the point of the page that lies at the left edge. */
  place(scale: number, x = 0) {
    dress(this.host, "transform", `translateX(${(-x * scale).toFixed(2)}px) scale(${scale.toFixed(4)})`);
  }

  /** The size the page believes it has, and what the phone takes away from it at the top and at the bottom. */
  size(height: number, top?: number, bottom?: number) {
    for (const name of ["height", "--app-height", "--spacing-app"]) dress(this.host, name, `${height}px`);
    if (top !== undefined) for (const name of ["--spacing-safe-top", "--safe-top"]) dress(this.host, name, `${top}px`);
    if (bottom !== undefined) {
      for (const name of ["--spacing-safe-bottom", "--safe-bottom"]) dress(this.host, name, `${bottom}px`);
    }
  }
}
