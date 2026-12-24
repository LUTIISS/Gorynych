import { useEffect, useState } from "react";

/** Anything quicker than this needs no sign that it takes time: the sign itself would only flicker. */
export const BLINK = 150;

/** Whether something has been going on for longer than a blink. `of` says what: for another thing the time begins anew. */
export function useSlow(going: boolean, of?: string): boolean {
  const [slow, setSlow] = useState<{ of?: string }>();
  useEffect(() => {
    if (!going) return;
    const timer = setTimeout(() => setSlow({ of }), BLINK);
    return () => {
      clearTimeout(timer);
      setSlow(undefined);
    };
  }, [going, of]);
  return going && slow !== undefined && slow.of === of;
}
