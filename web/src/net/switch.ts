import { useMemo } from "react";
import { switchNet } from "@/api/calls";
import { problemText } from "@/api/request";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";

export const useIsCut = (): boolean => useData((data) => data.net?.cut !== undefined);

/** For the keys and the search: pauses everybody, or lets them go on. */
export function useSwitchNet(): () => void {
  const isCut = useIsCut();
  return useMemo(() => () => void switchNet(!isCut).catch((error: unknown) => showNotice(problemText(error))), [isCut]);
}
