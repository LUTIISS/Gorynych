import { useState } from "react";
import { problemText } from "@/api/request";

/**
 * One press, and until the Mac has answered there is no second one. What went wrong is told by the row itself: a server says in several lines
 * what it has against its start, and a notice would be gone before they are read.
 */
export function useDeed(onDone: () => Promise<void>) {
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const run = async (deed: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await deed();
    } catch (error) {
      setProblem(problemText(error));
    }
    await onDone();
    setBusy(false);
  };
  return { isBusy, problem, run };
}
