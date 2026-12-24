import { useEffect } from "react";
import { readOutside } from "@/api/calls";
import { isRefusal } from "@/api/request";
import type { Outside } from "@/api/types";
import { askOutside, outside } from "@/state/outside";
import { useSession } from "@/state/session";
import { useStore } from "@/state/store";

/** Asks when a page that shows it is opened, and after a break: what the Mac has said meanwhile was not heard. */
export function useOutside(): Outside | undefined {
  const lost = useSession((session) => session.lost);
  useEffect(() => {
    if (lost) return;
    askOutside(readOutside).catch((error) => {
      // Whoever does not want to tell about the way cannot open it either.
      if (isRefusal(error)) outside.set({ step: "missing" });
    });
  }, [lost]);
  return useStore(outside, (value) => value);
}
