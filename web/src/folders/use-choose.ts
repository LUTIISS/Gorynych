import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { addProject, chooseFolder } from "@/api/calls";
import { problemText } from "@/api/request";
import { connect } from "@/context/connect";
import { ALL } from "@/context/context";
import { FOR_COPIES, keepIn } from "@/copies/copies";
import { ROOMY, useMedia } from "@/lib/hooks";
import { putProject, useData } from "@/state/data";
import { editNewChat, inProject } from "@/state/new-chat";
import { text } from "@/text";

interface Choosing {
  /** It is a project already, or one of the folders with context. */
  isListed(path: string): boolean;
  /** What is going to happen to the folder with this name. Undefined when there is nothing to do with it. */
  says(name: string, isListed: boolean): string | undefined;
  choose(path: string): Promise<void>;
  /** In the window of macOS, over the window of the app. */
  chooseInMac(): Promise<void>;
  busy: boolean;
  /** The window of macOS is open. */
  inMac: boolean;
  problem: string | undefined;
}

/**
 * What happens to a folder that is taken: it becomes a project, and one that is a project already gets a new chat. With
 * `contextOf` it becomes one of the folders with context of that project, or of all, and with `FOR_COPIES` the one where the
 * copies go. `choice` is the one that is chosen at the moment.
 */
export function useChoose(choice: string | undefined, onDone: () => void, contextOf?: string): Choosing {
  const projects = useData((data) => data.projects);
  const shared = useData((data) => data.sources);
  const [path, navigate] = useLocation();
  const roomy = useMedia(ROOMY);
  const [busy, setBusy] = useState(false);
  const [inMac, setInMac] = useState(false);
  const [problem, setProblem] = useState<string>();
  // The words were about the folder that was chosen then.
  useEffect(() => setProblem(undefined), [choice]);
  /** The form of a new chat is right behind the dialog, with everything that was filled in. */
  const isFormHere = path === "/new" || (path === "/" && roomy);

  const copies = useData((data) => data.copies);
  const isForCopies = contextOf === FOR_COPIES;
  const projectAt = (folder: string) => projects.find((project) => project.path === folder);
  const reader = projects.find(({ id }) => id === contextOf);
  const known = contextOf === ALL ? shared : (reader?.sources ?? []);
  const isListed = (folder: string) => {
    if (isForCopies) return copies?.folder === folder;
    return contextOf === undefined ? projectAt(folder) !== undefined : known.includes(folder);
  };
  const says = (name: string, listed: boolean) => {
    if (isForCopies) return listed ? undefined : text.copies.keepIn(name);
    if (contextOf !== undefined) return listed ? undefined : text.folders.connect(name);
    return listed ? text.folders.newChatIn(name) : text.folders.addThis(name);
  };

  const take = async (folder: string) => {
    if (!reader && contextOf !== ALL && !isForCopies) return setProblem(text.chats.noProject);
    setBusy(true);
    try {
      await (isForCopies ? keepIn(folder) : connect(reader, folder));
      onDone();
    } catch (error) {
      setProblem(problemText(error));
    }
    setBusy(false);
  };

  const choose = async (folder: string) => {
    setProblem(undefined);
    if (contextOf !== undefined) return isListed(folder) ? undefined : take(folder);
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
      editNewChat(inProject(project.id));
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

  return { isListed, says, choose, chooseInMac, busy, inMac, problem };
}
