import { type ComponentType, type ReactNode, useEffect, useState } from "react";
import { hello } from "@/api/calls";
import { language } from "@/lib/language";
import { loadAnew, takesAlong } from "@/state/luggage";

/** Those that come before anybody asks for them. */
const ahead: (() => Promise<void>)[] = [];

let isMissing = false;
/** This very page has been loaded anew for a part that did not come. A second time would not help either. */
const hasTried = takesAlong("later", () => isMissing) === true;

/**
 * A part of the page in a file of its own, so that the first screen does not have to wait for it. Most parts have come before
 * anybody asks for them (`fetchAhead`), and a `rare` one is asked for by whoever goes there. `Meanwhile` stands in the place of one
 * that has not come, and without it nothing does.
 */
export function later<P extends object>(
  load: () => Promise<ComponentType<P>>,
  Meanwhile?: ComponentType<P>,
  how?: "rare",
): ComponentType<P> {
  let part: ComponentType<P> | undefined;
  let coming: Promise<void> | undefined;
  const come = () => {
    coming ??= load().then(
      (loaded) => {
        part = loaded;
      },
      (problem: unknown) => {
        coming = undefined;
        throw problem;
      },
    );
    return coming;
  };
  if (how !== "rare") ahead.push(come);
  return function Later(props: P) {
    const [, setHere] = useState(part !== undefined);
    useEffect(() => {
      if (part) return;
      let isWanted = true;
      come().then(
        () => isWanted && setHere(true),
        () => comeBack(() => isWanted),
      );
      return () => {
        isWanted = false;
      };
    }, []);
    const Part = part;
    if (Part) return <Part {...props} />;
    return Meanwhile ? <Meanwhile {...props} /> : null;
  };
}

/**
 * The app was updated under an open page and has no such file any more, or the way to the Mac is broken: a browser does not ask
 * for the same file twice. Either way the page begins anew as soon as the Mac answers, with everything that was typed in it.
 */
async function comeBack(isWanted: () => boolean) {
  while (!hasTried && isWanted()) {
    if (await hello(5000).then(() => true, () => false)) {
      isMissing = true;
      if (isWanted()) loadAnew(language);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}

/** Everything else, one after another, once the first screen is there and nobody waits for anything. */
export async function fetchAhead() {
  // Whoever needs a part that did not come asks for it again.
  for (const come of ahead) await come().catch(() => {});
}

/** Comes with the first time that it is needed, and stays: a dialog has to fade away as well. */
export function Once({ when, children }: { when: boolean; children: ReactNode }) {
  const [was, setWas] = useState(when);
  if (when && !was) setWas(true);
  return was ? children : null;
}
