import { ListChecks, PanelRight } from "lucide-react";
import type { Project } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { SPACIOUS, useMedia } from "@/lib/hooks";
import { showCombo } from "@/lib/keys";
import { useOverlay } from "@/lib/overlay";
import { openOverviewWindow } from "@/lib/windows";
import { arrange, useArrangement } from "@/overview/arrangement";
import { bringBack, useIsOut } from "@/overview/own-window";
import { fold } from "@/papers/desk";
import { useBeside } from "@/papers/here";
import { useKeysOf, useShortcut } from "@/state/shortcuts";
import { text } from "@/text";

/** In the head of a chat: shows the overview of its project, beside the chat, over it, or in the window it lives in. */
export function OverviewButton({ project }: { project: Project }) {
  const isSpacious = useMedia(SPACIOUS);
  const isOut = useIsOut(project.id);
  const overlay = useOverlay();
  const { shown } = useArrangement();
  const keys = showCombo(useKeysOf()("overview"));
  const words = text.overview;
  /** The files that stand in its place right now. */
  const files = useBeside();
  const isOpen = !isOut && (isSpacious ? shown && !files : overlay.name === "overview");

  const toggle = () => {
    if (isOut) openOverviewWindow(project.id);
    else if (isSpacious && files) {
      fold(files.chatId);
      if (!shown) arrange({ shown: true });
    } else if (isSpacious) arrange({ shown: !shown });
    else if (isOpen) overlay.close();
    else overlay.open("overview");
  };
  useShortcut("overview", toggle);

  if (isOut && isSpacious) {
    return (
      <div className="flex items-center">
        <Tip label={words.show} keys={keys}>
          <Button variant="ghost" size="compact" onClick={toggle} className="font-normal text-muted-foreground">
            {words.isOut}
          </Button>
        </Tip>
        <Tip label={words.bringBack}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={words.bringBack}
            onClick={() => bringBack(project.id)}
            className="[&_svg]:size-4"
          >
            <PanelRight />
          </Button>
        </Tip>
      </div>
    );
  }
  const label = isOpen ? words.hide : isOut ? words.isOut : words.show;
  return (
    <Tip label={label} keys={keys}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-expanded={isOpen}
        onClick={toggle}
        className="md:[&_svg]:size-4"
      >
        <PanelRight className="max-md:hidden" />
        <ListChecks className="md:hidden" />
      </Button>
    </Tip>
  );
}
