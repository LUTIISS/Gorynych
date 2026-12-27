import { FolderPlus } from "lucide-react";
import { type ReactNode, useEffect, useMemo } from "react";
import type { Project, Task, Tree } from "@/api/types";
import { ProjectPicker } from "@/components/project-picker";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { TickLine } from "@/components/ui/tick";
import { ContextLine } from "@/context/context-line";
import { lately } from "@/lib/chats";
import { useOverlay } from "@/lib/overlay";
import { shortPath } from "@/lib/path";
import { added } from "@/overview/lines";
import { takeWords } from "@/project/begin-chat";
import { CopyChoice } from "@/project/copy-choice";
import { useKnownTask, useMyTasks, useTaskText } from "@/project/shelf";
import { SectionLabel } from "@/shell/chat-list";
import { data } from "@/state/data";
import { editNewChat, inProject, type NewChatDraft } from "@/state/new-chat";
import { setSettings, useSetting, yes } from "@/state/settings";
import { taskAddressIn } from "@/task/place";
import { TaskField } from "@/task/task-field";
import { branchFor, COPIES, placeOfTask } from "@/task/where";
import { text } from "@/text";

const NONE: Task[] = [];

/** The task that the words lead to, by a link of any kind. The first one that is known. */
export function useTaskIn(words: string): Task | undefined {
  const address = taskAddressIn(words);
  const known = useKnownTask(address ?? "").task;
  const read = useTaskText(address ?? "", address !== undefined && !known).value?.task;
  return address ? (known ?? read) : undefined;
}

/** The branch of the copy that is made with the chat. Undefined: it begins in what is there already. */
export const newBranchOf = ({ newCopy }: NewChatDraft, task: Task | undefined, copies: readonly Tree[]): string | undefined =>
  newCopy === undefined || copies.length === 0 ? undefined : newCopy || (task ? branchFor(task, copies) : "");

interface PlaceOfChatProps {
  draft: NewChatDraft;
  task: Task | undefined;
  projects: Project[];
  chosen: Project | undefined;
  copies: Tree[];
  /** The working copy that is chosen, if it is not the folder of the project. */
  folder: string | undefined;
  onChoose(id: string): void;
}

/** What it is about and where the agents will work: the task, the project, and in it the folder or a working copy. */
export function PlaceOfChat({ draft, task, projects, chosen, copies, folder, onChoose }: PlaceOfChatProps) {
  const overlay = useOverlay();
  const add = () => overlay.open("folders");
  // Read, not followed: the order must not change while somebody looks for a name in it.
  const ordered = useMemo(() => lately(projects, data.get().chats), [projects]);
  const mine = useMyTasks(true).value?.tasks ?? NONE;
  const wantsCopies = useSetting(COPIES, yes);
  const branch = newBranchOf(draft, task, copies);

  /** Where a task belongs it says by itself. */
  const put = (next: Task) => {
    const { projectId, folder: own } = placeOfTask(next, projects);
    editNewChat({ ...(projectId && inProject(projectId, own)), newCopy: wantsCopies && !own ? "" : undefined, placedFor: next.url });
  };
  // By a link in the words. Once: whoever chooses another project afterwards means it.
  useEffect(() => {
    if (task && draft.placedFor !== task.url) put(task);
  }, [task?.url]);

  const choose = (next: Task | undefined) => {
    const rest = task ? draft.words.replace(takeWords(task), "").trim() : draft.words;
    if (next) put(next);
    editNewChat({ words: next ? added(rest, takeWords(next)) : rest, ...(!next && { placedFor: undefined, newCopy: undefined }) });
  };

  if (projects.length === 0) {
    return (
      <section>
        <SectionLabel>{text.newChat.project}</SectionLabel>
        <Message
          title={text.newChat.noProjects}
          action={
            <Button variant="primary" onClick={add}>
              <FolderPlus />
              {text.newChat.addProject}
            </Button>
          }
          className="rounded-xl border bg-card p-3.5 md:p-4"
        >
          {text.newChat.noProjectsText}
        </Message>
      </section>
    );
  }
  return (
    <>
      {task || mine.length > 0 ? (
        <Part label={text.task.one}>
          <TaskField mine={mine} project={chosen} chosen={task} onChoose={choose} />
        </Part>
      ) : null}
      {/* Side by side, so that a list of copies that comes a moment later moves nothing below */}
      <div className="flex gap-3 max-sm:flex-col max-sm:gap-1">
        <Part label={text.newChat.project}>
          <ProjectPicker projects={ordered} chosen={chosen} onChoose={onChoose} onAdd={add} />
          {chosen ? <ContextLine project={chosen} /> : null}
        </Part>
        {chosen && (copies.length > 1 || branch !== undefined || (task && copies.length > 0)) ? (
          <Part label={text.trees.one}>
            <CopyChoice
              copies={copies}
              chosen={folder}
              isNew={branch !== undefined}
              onChoose={(next) => editNewChat({ ...inProject(chosen.id, next), newCopy: undefined })}
              onNew={() => editNewChat({ ...inProject(chosen.id), newCopy: "" })}
            />
          </Part>
        ) : null}
      </div>
      {chosen && branch !== undefined ? (
        <div className="rounded-xl border bg-card px-3.5 pt-3 pb-1.5 md:px-4">
          <Field
            label={text.trees.branch}
            hint={text.trees.branchHint(`${shortPath(chosen.path)}-trees`)}
            value={branch}
            onChange={({ target }) => editNewChat({ newCopy: target.value })}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <div className="mt-1.5">
            {task ? <TickLine on={wantsCopies} label={text.trees.always} onChange={(on) => void setSettings({ [COPIES]: on || null })} /> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

const Part = ({ label, children }: { label: string; children: ReactNode }) => (
  <section className="min-w-0 flex-1">
    <SectionLabel>{label}</SectionLabel>
    {children}
  </section>
);
