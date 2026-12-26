import { useCallback, useEffect, useRef, useState } from "react";
import { readContainers, readServers } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Containers, Servers } from "@/api/types";
import { useWhileSeen } from "@/lib/hooks";
import { createStore, useStore } from "@/state/store";

/** What was seen last, by project: whoever comes back does not look at an empty place first. */
const servers = createStore<Readonly<Record<string, Servers>>>({});
const containers = createStore<Readonly<Record<string, Containers>>>({});

/** A server is found in some hundredths of a second. Docker takes a second or two for each answer. */
const EVERY = 4000;
const EVERY_OF_DOCKER = 10_000;

/** What runs for a project, for as long as somebody looks. `look` asks at once, after something was done. */
export function useServers(projectId: string) {
  const seen = useStore(servers, (all) => all[projectId]);
  const [problem, setProblem] = useState<string>();
  const asking = useRef(false);
  const look = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      const found = await readServers(projectId);
      servers.set({ ...servers.get(), [projectId]: found });
      setProblem(undefined);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      asking.current = false;
    }
  }, [projectId]);
  useWhileSeen(() => void look(), EVERY, projectId);
  return { servers: seen, problem, look };
}

export function useContainers(projectId: string) {
  const seen = useStore(containers, (all) => all[projectId]);
  const asking = useRef(false);
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => void (isHere.current = false);
  }, []);
  const look = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    // Whether Docker answers is told apart from the servers, and without an answer the last one stays.
    const found = await readContainers(projectId).catch(() => undefined);
    asking.current = false;
    if (found && isHere.current) containers.set({ ...containers.get(), [projectId]: found });
  }, [projectId]);
  useWhileSeen(() => void look(), EVERY_OF_DOCKER, projectId);
  return { containers: seen, look };
}
