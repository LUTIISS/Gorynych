import { useMemo } from "react";
import { SPACIOUS } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { isElsewhere } from "@/macs/mark";
import { arrange } from "@/overview/arrangement";
import { useChatHere } from "@/papers/here";
import { useData } from "@/state/data";

/** Leads to all servers of the project: beside the chat where there is room, and otherwise over it. Nothing where the chat has no project here. */
export function useShowServers(): (() => void) | undefined {
  const { open } = useOverlay();
  const chatId = useChatHere();
  const hasProject = useData(({ chats, projects }) => {
    const chat = chats.find(({ id }) => id === chatId);
    return chat !== undefined && !isElsewhere(chat.id) && projects.some(({ id }) => id === chat.projectId);
  });
  return useMemo(() => {
    if (!hasProject) return undefined;
    return () => {
      arrange({ face: "servers", shown: true });
      if (!matchMedia(SPACIOUS).matches) open("overview");
    };
  }, [hasProject, open]);
}
