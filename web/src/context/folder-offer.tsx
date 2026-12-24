import { NotebookText } from "lucide-react";
import { useState } from "react";
import { findDropped } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Project } from "@/api/types";
import { Button } from "@/components/ui/button";
import { useOverlay } from "@/lib/overlay";
import { shortPath } from "@/lib/path";
import { showNotice } from "@/state/notice";
import { text } from "@/text";
import { connect } from "./connect";
import { type Dropped, dropped } from "./dropped";
import { useContextOf } from "./shelf";

/** Folders that were dropped on a message, one after another. */
export function useFolderOffers() {
  const [offers, setOffers] = useState<readonly Dropped[]>([]);
  return {
    first: offers[0],
    take: (folders: readonly Dropped[]) => setOffers((before) => [...before, ...folders]),
    done: () => setOffers(([, ...rest]) => rest),
  };
}

interface FolderOfferProps {
  folder: Dropped;
  project: Project;
  /** It is connected, or nobody wants it. */
  onDone(): void;
}

/** A folder cannot go along with a message. But the agents can know it, and that is most likely what was meant. */
export function FolderOffer({ folder, project, onDone }: FolderOfferProps) {
  const known = useContextOf(project);
  const overlay = useOverlay();
  const [isLooking, setLooking] = useState(false);
  const words = text.context.dropped;

  const take = async () => {
    setLooking(true);
    try {
      const { paths } = await findDropped(folder.name.normalize("NFC"), await folder.inside);
      const [path] = paths;
      if (paths.length === 1 && path) {
        if (!known.includes(path)) await connect(project, path);
        showNotice(words.done(shortPath(path)));
      } else {
        // Several of them, or none where the Mac may look by itself: then the person shows it.
        dropped.set(folder.name.normalize("NFC"));
        overlay.open("folders", project.id);
      }
      onDone();
    } catch (error) {
      showNotice(text.actions.failed(problemText(error)));
      setLooking(false);
    }
  };

  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3.5 py-2.5 text-small md:px-4">
      <NotebookText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1 basis-popup text-soft-foreground wrap-anywhere">{words.offer(folder.name, project.name)}</p>
      <div className="ms-auto flex gap-1.5">
        <Button variant="ghost" size="compact" onClick={onDone}>
          {words.no}
        </Button>
        <Button variant="primary" size="compact" disabled={isLooking} onClick={() => void take()}>
          {isLooking ? words.looking : text.folders.connectAny}
        </Button>
      </div>
    </div>
  );
}
