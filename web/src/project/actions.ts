import { openNote, revealProject } from "@/api/calls";
import { problemText } from "@/api/request";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** For things that the Mac does and the page does not see. A refusal is told in a notice. */
async function attempt(act: () => Promise<unknown>) {
  try {
    await act();
  } catch (error) {
    showNotice(text.actions.failed(problemText(error)));
  }
}

export const reveal = (projectId: string) => attempt(() => revealProject(projectId));

export const openNoteOf = (projectId: string, path: string) => attempt(() => openNote(projectId, path));
