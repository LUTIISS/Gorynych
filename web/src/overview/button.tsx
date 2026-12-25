import { ListChecks, PanelRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { SPACIOUS, useMedia } from "@/lib/hooks";
import { showCombo } from "@/lib/keys";
import { useOverlay } from "@/lib/overlay";
import { arrange, useArrangement } from "@/overview/arrangement";
import { fold } from "@/papers/desk";
import { useBeside } from "@/papers/here";
import { useKeysOf, useShortcut } from "@/state/shortcuts";
import { text } from "@/text";

/** In the head of a chat: shows the overview, beside the chat or over it. */
export function OverviewButton() {
  const isSpacious = useMedia(SPACIOUS);
  const overlay = useOverlay();
  const { shown } = useArrangement();
  const keys = showCombo(useKeysOf()("overview"));
  /** The files that stand in its place right now. */
  const files = useBeside();
  const isOpen = isSpacious ? shown && !files : overlay.name === "overview";

  const toggle = () => {
    if (isSpacious && files) {
      fold(files.chatId);
      if (!shown) arrange({ shown: true });
    } else if (isSpacious) arrange({ shown: !shown });
    else if (isOpen) overlay.close();
    else overlay.open("overview");
  };
  useShortcut("overview", toggle);

  const label = isOpen ? text.overview.hide : text.overview.show;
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
