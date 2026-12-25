import { useLocation } from "wouter";
import { ROOMY } from "@/lib/hooks";
import { usePlace } from "@/overview/context";
import { collapsed, toggleSidebar } from "@/state/sidebar";
import { face, goTo } from "@/tree/state";

/**
 * The folder of a copy in the sidebar, which comes back for it when it was folded away. Where there is no room for one it has a screen
 * of its own. `at` is missing for the folder of the project.
 */
export function useShowFiles() {
  const { project } = usePlace();
  const [, navigate] = useLocation();
  return (at: string | undefined) => {
    goTo({ projectId: project.id, at }, undefined);
    if (!matchMedia(ROOMY).matches) return navigate("/files");
    if (collapsed.get()) toggleSidebar();
    face.set("files");
  };
}
