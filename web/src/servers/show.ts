import { useMemo } from "react";
import { SPACIOUS } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { arrange } from "@/overview/arrangement";
import { useProjectHere } from "./site";

/** Leads to all servers of the project: beside the chat where there is room, and otherwise over it. Nothing where the chat has no project here. */
export function useShowServers(): (() => void) | undefined {
  const { open } = useOverlay();
  const hasProject = useProjectHere() !== undefined;
  return useMemo(() => {
    if (!hasProject) return undefined;
    return () => {
      arrange({ face: "servers", shown: true });
      if (!matchMedia(SPACIOUS).matches) open("overview");
    };
  }, [hasProject, open]);
}
