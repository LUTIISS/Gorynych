import { useEffect } from "react";
import { readNear } from "@/api/calls";
import { isRefusal } from "@/api/request";
import type { Near } from "@/api/types";
import { useData } from "@/state/data";
import { askNear, near } from "@/state/near";
import { useSession } from "@/state/session";
import { useStore } from "@/state/store";

/** Asks when a page that shows it is opened, and once more after a break: what was said meanwhile was not heard. */
export function useNear(): Near | undefined {
  const lost = useSession((session) => session.lost);
  const hears = useData(({ ready }) => ready);
  useEffect(() => {
    if (lost) return;
    askNear(readNear).catch((error) => {
      // Whoever does not want to tell about the way cannot open it either.
      if (isRefusal(error)) near.set({ near: "missing" });
    });
  }, [lost, hears]);
  return useStore(near, (value) => value);
}
