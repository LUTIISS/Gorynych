import { Folder, FolderPlus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "wouter";
import { removeProject } from "@/api/calls";
import type { Project } from "@/api/types";
import { Marked } from "@/components/marked";
import { FEW } from "@/components/project-picker";
import { Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { SearchField } from "@/components/ui/search-field";
import { placeOf } from "@/lib/chats";
import { useOverlay } from "@/lib/overlay";
import { shortPath } from "@/lib/path";
import { marksOf, matches } from "@/lib/words";
import { Screen } from "@/shell/screen";
import { change, useData } from "@/state/data";
import { text } from "@/text";

export function ProjectsScreen() {
  const ready = useData((data) => data.ready);
  const projects = useData((data) => data.projects);
  const chats = useData((data) => data.chats);
  const overlay = useOverlay();
  const [words, setWords] = useState("");
  const found = projects.filter(({ name }) => matches(name, words));
  const add = (
    <Button variant="primary" onClick={() => overlay.open("folders")}>
      <FolderPlus />
      {text.projects.add}
    </Button>
  );
  return (
    <Screen title={text.projects.title} back="/more">
      {!ready ? <SkeletonRows count={4} className="h-16 rounded-xl" /> : null}
      {ready && projects.length === 0 ? (
        <Message title={text.projects.empty} action={add}>
          {text.projects.emptyText}
        </Message>
      ) : null}
      {ready && projects.length > 0 ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-soft-foreground">{text.projects.lead}</p>
            {add}
          </div>
          {projects.length > FEW ? <SearchField label={text.projects.find} value={words} onChange={setWords} /> : null}
          {found.length > 0 ? (
            <ul aria-label={text.projects.title} className="flex flex-col divide-y rounded-xl border bg-card">
              {found.map((project) => (
                <ProjectRow
                  key={project.id}
                  project={project}
                  words={words}
                  chats={chats.filter((chat) => chat.projectId === project.id && placeOf(chat) === "chats").length}
                />
              ))}
            </ul>
          ) : (
            <p role="status" className="text-muted-foreground">
              {text.projects.nothing}
            </p>
          )}
        </div>
      ) : null}
    </Screen>
  );
}

function ProjectRow({ project, words, chats }: { project: Project; words: string; chats: number }) {
  const [removing, setRemoving] = useState(false);
  return (
    <li className="flex min-h-16 items-center gap-3 py-2 ps-4 pe-2">
      <Folder className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          <Marked text={project.name} marks={marksOf(project.name, words)} />
        </p>
        <p className="truncate font-mono text-small text-muted-foreground" title={project.path}>
          {shortPath(project.path)}
        </p>
      </div>
      {chats > 0 ? (
        <Button asChild variant="ghost" size="compact" className="font-normal text-muted-foreground tabular-nums">
          <Link href={`/chats?project=${encodeURIComponent(project.id)}`} aria-label={text.projects.chatsOf(chats, project.name)}>
            {text.projects.chats(chats)}
          </Link>
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="icon"
        className="[&_svg]:size-4"
        aria-label={text.projects.removeLabel(project.name)}
        title={text.projects.remove}
        onClick={() => setRemoving(true)}
      >
        <Trash2 />
      </Button>
      <Confirm
        open={removing}
        onClose={() => setRemoving(false)}
        title={text.projects.removeTitle(project.name)}
        text={text.projects.removeText}
        action={text.projects.remove}
        onConfirm={async () => {
          await removeProject(project.id);
          change(({ projects }) => ({ projects: projects.filter(({ id }) => id !== project.id) }));
        }}
      />
    </li>
  );
}
