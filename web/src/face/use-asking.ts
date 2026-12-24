import { useEffect, useRef, useState } from "react";
import { type Asker, type Asking, calm, createAsker, type Way } from "@/face/asker";
import { whyNot } from "@/face/reason";
import { kindOf } from "@/lib/device";

export interface Question extends Asking {
  press(): void;
}

/**
 * Asks the person as long as the component is there. `way` has to stay the same. `byItself`: at once and without a touch,
 * but only the first time, because Safari allows no more.
 */
export function useAsking<Asked, Answer>(way: Way<Asked, Answer>, byItself = false): Question {
  const [asking, setAsking] = useState(calm);
  const asker = useRef<Asker>(undefined);

  useEffect(() => {
    const own = createAsker(way, {
      change: setAsking,
      why: (error, took) => whyNot(error, took, kindOf(navigator)),
    });
    asker.current = own;
    let begun = false;
    // Behind another window or in a pocket nobody can answer, and the one time without a touch would be lost.
    const look = () => {
      if (document.visibilityState !== "visible") return;
      if (begun) own.refresh();
      else own.begin(byItself);
      begun = true;
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      own.end();
    };
  }, [way, byItself]);

  return { ...asking, press: () => asker.current?.press() };
}
