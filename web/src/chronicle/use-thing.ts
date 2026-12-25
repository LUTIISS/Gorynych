import { useCallback, useEffect, useRef } from "react";
import { loadPhotos } from "./thing/photos";
import { buildThing, type Thing } from "./thing/thing";

/** Nothing when this browser cannot draw it. */
type Ready = Promise<Thing | undefined>;

const quiet: (then: () => void) => void = (then) => ("requestIdleCallback" in window ? window.requestIdleCallback(then, { timeout: 1500 }) : setTimeout(then, 300));

/**
 * The thing is unpacked once, soon after the chronicle has opened, so that the first press finds it ready. It goes when the page goes. A phone that has put
 * the page aside may take its picture away meanwhile: then there is a new one at the next press.
 */
export function useThing(): () => Ready {
  const held = useRef<Ready>(undefined);
  const take = useCallback(() => {
    held.current ??= loadPhotos()
      .then(buildThing)
      .then((thing) => {
        thing?.canvas.addEventListener("webglcontextlost", () => (held.current = undefined), { once: true });
        return thing;
      })
      .catch(() => {
        // The network was away for a moment. The next press tries again.
        held.current = undefined;
        return undefined;
      });
    return held.current;
  }, []);
  useEffect(() => {
    let isHere = true;
    quiet(() => isHere && void take());
    return () => {
      isHere = false;
      void held.current?.then((thing) => thing?.end());
      held.current = undefined;
    };
  }, [take]);
  return take;
}
