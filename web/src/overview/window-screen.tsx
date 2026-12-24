import { PanelRight } from "lucide-react";
import type { Project } from "@/api/types";
import { Coming } from "@/overview/at-hand";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { showCombo } from "@/lib/keys";
import { OverviewHead } from "@/overview/head";
import { Overview } from "@/overview/overview";
import { bringBack, useOwnWindow } from "@/overview/own-window";
import { byClipboard } from "@/overview/say";
import { usePageTitle } from "@/shell/screen";
import { useData } from "@/state/data";
import { useKeysOf, useShortcut } from "@/state/shortcuts";
import { text } from "@/text";

/** The overview of a project in a window of its own. Nothing leads from here to other places. */
export function OverviewWindow({ id }: { id: string }) {
  const project = useData((data) => data.projects.find((one) => one.id === id));
  const ready = useData((data) => data.ready);
  usePageTitle(project ? text.overview.windowTitle(project.name) : text.overview.title);
  if (project) return <Own project={project} />;
  if (!ready) return <Coming lines={3} />;
  return (
    <div className="p-5 pt-10">
      <Message title={text.chats.noProject} />
    </div>
  );
}

function Own({ project }: { project: Project }) {
  const { isBack, stay } = useOwnWindow(project.id);
  const back = () => bringBack(project.id);
  const keys = showCombo(useKeysOf()("overview"));
  useShortcut("overview", isBack ? undefined : back);
  const words = text.overview;
  if (isBack) {
    return (
      <div role="status" className="p-5 pt-10">
        <Message title={words.isBack} action={<Button onClick={stay}>{words.stay}</Button>}>
          {words.isBackText}
        </Message>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-sidebar">
      <OverviewHead project={project} title={<h1 className="truncate text-title font-semibold">{project.name}</h1>}>
        <Tip label={words.backToChat} keys={keys}>
          <Button variant="ghost" size="icon" aria-label={words.backToChat} onClick={back} className="[&_svg]:size-4">
            <PanelRight />
          </Button>
        </Tip>
      </OverviewHead>
      <div className="scroller quiet-scrollbar min-h-0 flex-1 pb-safe-bottom">
        <Overview project={project} say={byClipboard} />
      </div>
    </div>
  );
}
