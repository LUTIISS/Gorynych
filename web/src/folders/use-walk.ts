import { useEffect, useState } from "react";
import { readFolders } from "@/api/calls";
import { problemText } from "@/api/request";
import { useSession } from "@/state/session";
import { createWalk, type Walk } from "./walk";

/** A walk that lives as long as the dialog. */
export function useWalk(): Walk {
  const [walk] = useState(() => createWalk({ read: readFolders, reason: problemText }));
  const lost = useSession((session) => session.lost);
  useEffect(() => {
    void walk.start();
    return walk.stop;
  }, [walk]);
  useEffect(() => {
    if (!lost) walk.again();
  }, [walk, lost]);
  return walk;
}
