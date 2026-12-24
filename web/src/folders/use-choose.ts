import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { addProject, chooseFolder } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Project } from "@/api/types";
import { ROOMY, useMedia } from "@/lib/hooks";
import { putProject, useData } from "@/state/data";
import { editNewChat } from "@/state/new-chat";

interface Choosing {
  /** The project that this folder is already. */
  projectAt(path: string): Project | undefined;
  choose(path: string): Promise<void>;
  /** In the window of macOS, over the window of the app. */
  chooseInMac(): Promise<void>;
  busy: boolean;
  /** The window of macOS is open. */
  inMac: boolean;
  problem: string | undefined;
}

/**
 * What happens to a folder that is taken: it becomes a project, and one that is a project already gets a new chat. `choice`
 * is the one that is chosen at the moment.
 */
export function useChoose(choice: string | undefined, onDone: () => void): Choosing {
  const projects = useData((data) => data.projects);
  const [path, navigate] = useLocation();
  const roomy = useMedia(ROOMY);
  const [busy, setBusy] = useState(false);
  const [inMac, setInMac] = useState(false);
  const [problem, setProblem] = useState<string>();
  // The words were about the folder that was chosen then.
  useEffect(() => setProblem(undefined), [choice]);
  /** The form of a new chat is right behind the dialog, with everything that was filled in. */
  const isFormHere = path === "/new" || (path === "/" && roomy);

  const projectAt = (folder: string) => projects.find((project) => project.path === folder);

  const choose = async (folder: string) => {
    setProblem(undefined);
    const known = projectAt(folder);
    if (known && !isFormHere) {
      navigate(`/new?project=${encodeURIComponent(known.id)}`, { replace: true });
      return;
    }
    setBusy(true);
    try {
      const project = known ?? (await addProject(folder));
      putProject(project);
      // Whoever has just added a project most likely wants to talk in it.
      editNewChat({ projectId: project.id });
      onDone();
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };

  const chooseInMac = async () => {
    setProblem(undefined);
    setInMac(true);
    try {
      const { path: chosen } = await chooseFolder();
      if (chosen !== null) await choose(chosen);
    } catch (error) {
      setProblem(problemText(error));
    }
    setInMac(false);
  };

  return { projectAt, choose, chooseInMac, busy, inMac, problem };
}
