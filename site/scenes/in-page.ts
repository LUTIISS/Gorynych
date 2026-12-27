/**
 * Runs inside the real page and takes it down as it stands: the elements, and those rules of its styles that say something
 * about them at this size. Everything here is sent to the browser as text, so it uses nothing from outside.
 */

/** Which selectors of which rules are needed, by the place of the rule in the styles. */
export type Kept = Record<number, number[]>;

export interface Wish {
  /** What to take. */
  root: string;
  /** Elements the site has to find again, by a name of their own: `data-part`. */
  parts: Record<string, string>;
  /** The name of the product, which must not stand in what is kept. */
  name: string;
  /** It is never drawn at another width than now, so what is not seen now never is. */
  isFixed?: boolean;
}

export interface Taken {
  html: string;
  kept: Kept;
}

export interface Freezer {
  take(wish: Wish): Taken;
  styles(kept: Kept): string;
}

export function installFreezer() {
  type Visit = (rule: CSSStyleRule, id: number) => string | undefined;

  const split = (selectors: string): string[] => {
    const parts: string[] = [];
    let depth = 0;
    let from = 0;
    for (let place = 0; place < selectors.length; place += 1) {
      const letter = selectors[place];
      if (letter === "\\") place += 1;
      else if (letter === "(" || letter === "[") depth += 1;
      else if (letter === ")" || letter === "]") depth -= 1;
      else if (letter === "," && depth === 0) {
        parts.push(selectors.slice(from, place).trim());
        from = place + 1;
      }
    }
    return [...parts, selectors.slice(from).trim()];
  };

  /** Goes through all rules that count at this size, in their order, and writes down what `visit` makes of them. */
  const walk = (visit: Visit, keyframes: (rule: CSSKeyframesRule) => string) => {
    let id = 0;
    const go = (rules: CSSRuleList): string => {
      let out = "";
      for (const rule of rules) {
        if (rule instanceof CSSStyleRule) {
          id += 1;
          if (rule.cssRules.length > 0) throw new Error(`nested: ${rule.selectorText}`);
          out += visit(rule, id) ?? "";
        } else if (rule instanceof CSSMediaRule) {
          const counts = matchMedia(rule.conditionText).matches;
          const inside = go(rule.cssRules);
          if (counts) out += inside;
        } else if (rule instanceof CSSSupportsRule) {
          const inside = go(rule.cssRules);
          if (CSS.supports(rule.conditionText)) out += inside;
        } else if (rule instanceof CSSLayerBlockRule) {
          const inside = go(rule.cssRules);
          if (inside) out += `@layer ${rule.name}{${inside}}`;
        } else if (rule instanceof CSSContainerRule) {
          const inside = go(rule.cssRules);
          if (inside) out += `@container ${rule.conditionText}{${inside}}`;
        } else if (rule instanceof CSSLayerStatementRule) out += `@layer ${[...rule.nameList].join(",")};`;
        else if (rule instanceof CSSKeyframesRule) out += keyframes(rule);
      }
      return out;
    };
    // Only what the app has brought along. A dialog puts styles of its own into the page, and then every number would be another one.
    const own = [...document.styleSheets].filter(({ href }) => href !== null);
    return own.map((sheet) => go(sheet.cssRules)).join("");
  };

  const HANDS = /(?<!\\):(hover|active|focus|focus-visible|focus-within|autofill)\b/;
  const PARTS =
    /(?<!\\)::?(before|after|placeholder|marker|selection|backdrop|file-selector-button|-webkit-[\w-]+|highlight\([^)]*\))/g;

  const isNeeded = (selector: string): boolean => {
    if (HANDS.test(selector.replace(/:not\([^)]*\)/g, ""))) return false;
    const plain = selector.replace(PARTS, "").trim() || "*";
    try {
      return document.querySelector(plain) !== null;
    } catch {
      return false;
    }
  };

  /** "\32 xl\:p-4" is the class "2xl:p-4". */
  const plainName = (name: string) =>
    name.replace(/\\([0-9a-f]{1,6}) ?|\\(.)/gi, (_, code: string, sign: string) =>
      code ? String.fromCodePoint(Number.parseInt(code, 16)) : sign,
    );

  const CLASS = /\.((?:\\[0-9a-f]{1,6} ?|\\.|[\w-]|[^\x00-\x7f])+)/gi;

  // Drawing itself needs these, whatever the styles say.
  const DRAWS = new Set([
    ..."class style placeholder rows type checked disabled width height".split(" "),
    ..."viewBox preserveAspectRatio vector-effect transform fill stroke opacity clip-path d x y r points".split(" "),
  ]);
  const isDrawn = (name: string) =>
    DRAWS.has(name) || /^(stroke|fill)-|^(c|r)[xy]$|^[xy][12]$|^data-(part|scroll|chat|beside-list)$/.test(name);

  /** A field with words of the person, which nobody sees in an attribute before it is asked for them. */
  const isWrittenIn = (one: Element): one is HTMLInputElement => one instanceof HTMLInputElement && one.type === "text" && one.value !== "";

  /**
   * Takes out of the page itself what nobody would see, before anybody looks which rules it needs. Its picture is taken already. What comes back puts
   * everything into its place again: the app may go on, and be taken down once more.
   */
  const leaveOut = (from: HTMLElement, isFixed: boolean): (() => void) => {
    const gone: Element[] = [];
    const rooms: [HTMLElement, string][] = [];
    for (const one of from.querySelectorAll<HTMLElement>("*")) {
      // The styles of the app itself stand in its body as well.
      if (!(one instanceof HTMLElement) || one.matches("link, style, script") || one.querySelector("[data-part]")) continue;
      const { display, opacity } = getComputedStyle(one);
      if (display === "none") {
        if (isFixed && !one.matches("[data-part]")) gone.push(one);
      }
      // Buttons that only show themselves under a hand keep their room, and nothing else of them comes along.
      else if (opacity === "0" && one.childElementCount > 0) rooms.push([one, `width:${one.offsetWidth}px;height:${one.offsetHeight}px`]);
    }
    const undo: (() => void)[] = [];
    for (const one of gone) {
      const place = new Comment();
      one.replaceWith(place);
      undo.push(() => place.replaceWith(one));
    }
    for (const [one, room] of rooms) {
      const [inside, had] = [[...one.childNodes], one.style.cssText];
      one.replaceChildren();
      one.style.cssText += room;
      undo.push(() => {
        one.replaceChildren(...inside);
        one.style.cssText = had;
      });
    }
    return () => undo.reverse().forEach((back) => back());
  };

  const take = ({ root, parts, name, isFixed = false }: Wish): Taken => {
    const from = document.querySelector<HTMLElement>(root);
    if (!from) throw new Error(`nothing at ${root}`);
    for (const [part, selector] of Object.entries(parts)) {
      const found = from.querySelectorAll(selector);
      if (found.length === 0) throw new Error(`no ${part} at ${selector}`);
      for (const one of found) one.setAttribute("data-part", part);
    }
    const putBack = leaveOut(from, isFixed);
    const kept: Kept = {};
    const classes = new Set<string>();
    const attributes = new Set<string>();
    walk(
      (rule, id) => {
        const needed = split(rule.selectorText).flatMap((selector, place) => {
          if (!isNeeded(selector)) return [];
          for (const [, found] of selector.matchAll(CLASS)) classes.add(plainName(found!));
          for (const [, found] of selector.matchAll(/\[([\w-]+)/g)) attributes.add(found!);
          return [place];
        });
        if (needed.length > 0) kept[id] = needed;
        return undefined;
      },
      () => "",
    );

    // On the site the row of a chat in the list and its card on the board have to find each other.
    for (const one of from.querySelectorAll<HTMLElement>("a[href^='/chat/']")) {
      one.dataset.chat = one.getAttribute("href")!.slice("/chat/".length);
    }
    // What is not written in the elements themselves would be lost in the copy.
    for (const one of from.querySelectorAll("*")) {
      if (one.scrollTop || one.scrollLeft) one.setAttribute("data-scroll", `${one.scrollLeft} ${one.scrollTop}`);
      if (one instanceof HTMLInputElement) one.toggleAttribute("checked", one.checked);
      if (isWrittenIn(one)) one.setAttribute("value", one.value);
    }
    const copy = from.cloneNode(true) as HTMLElement;
    putBack();
    for (const mark of ["data-part", "data-scroll"]) {
      for (const one of from.querySelectorAll(`[${mark}]`)) one.removeAttribute(mark);
    }
    for (const one of copy.querySelectorAll("script, link, .sr-only, [hidden], [role=status]:empty")) one.remove();
    for (const one of [copy, ...copy.querySelectorAll("*")]) {
      for (const { name } of [...one.attributes]) {
        if (!isDrawn(name) && !attributes.has(name) && !(name === "value" && isWrittenIn(one))) one.removeAttribute(name);
      }
      const left = [...one.classList].filter((name) => classes.has(name));
      if (left.length > 0) one.setAttribute("class", left.join(" "));
      else one.removeAttribute("class");
    }
    // A page has one main part, and that is not in the picture of a window.
    const html = (root === "#root" ? copy.innerHTML : copy.outerHTML)
      .replaceAll(name, "%name%")
      .replace(/<!--.*?-->/g, "")
      .replace(/<(\/?)main\b/g, "<$1div");
    return { html, kept };
  };

  /** The rules that any of the taken pages needs, for one shadow root. The theme is decided, so nothing asks for it. */
  const styles = (kept: Kept): string => {
    const root = document.documentElement;
    const names = new Set<string>();
    const isRoot = (selector: string) => /^(:root|html|\[data-palette)/.test(selector);
    let motions = "";
    let text = walk(
      (rule, id) => {
        const needed = kept[id];
        if (!needed) return undefined;
        const selectors = split(rule.selectorText).filter((_, place) => needed.includes(place));
        if (selectors.some((selector) => isRoot(selector) && root.matches(selector.replace(PARTS, "")))) {
          for (const name of rule.style) if (name.startsWith("--")) names.add(name);
          return undefined;
        }
        // There is no root element in there. What the app says about something in a page like this one is said about it plainly.
        const own = selectors.map((selector) => (selector === "body" ? ".body" : selector.replace(/^(?::root|html)[^\s>+~]*\s+(?=\S)/, "")));
        return `${own.join(",")}{${rule.style.cssText}}`;
      },
      (rule) => {
        motions += rule.cssText;
        return "";
      },
    );
    const dark = (value: string) =>
      value.replace(/light-dark\(\s*((?:[^(),]|\([^()]*\))+),\s*((?:[^()]|\([^()]*\))+)\)/g, "$2");
    text = dark(text);
    const isUsed = (name: string) => text.includes(`var(${name}`) || text.includes(`${name}:`);
    const known = getComputedStyle(root);
    // `initial` and a gap both read as nothing, and between the two stands whether a colour of the day or of the night counts.
    const probe = document.body.appendChild(document.createElement("i"));
    const isUnset = (name: string) => {
      probe.style.setProperty("--probe", `var(${name}, nowhere)`);
      return getComputedStyle(probe).getPropertyValue("--probe").trim() === "nowhere";
    };
    const valueOf = (name: string) => dark(known.getPropertyValue(name).trim()) || (isUnset(name) ? "initial" : " ");
    const values = [...names].filter(isUsed).map((name) => `${name}:${valueOf(name)}`);
    probe.remove();
    const marked = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .filter((rule) => rule instanceof CSSPropertyRule && isUsed(rule.name)) as CSSPropertyRule[];
    const first = marked.map(({ name, initialValue }) => `${name}:${initialValue || "initial"}`);
    const moves = motions.match(/@keyframes [^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g) ?? [];
    const all = text + values.join();
    const needed = moves.filter((move) => all.includes(`:${/@keyframes ([^\s{]+)/.exec(move)![1]!} `));
    return `:host{${values.join(";")}}@layer first{*,::before,::after{${first.join(";")}}}${text}${needed.join("")}`;
  };

  Object.assign(window, { freezer: { take, styles } });
}
