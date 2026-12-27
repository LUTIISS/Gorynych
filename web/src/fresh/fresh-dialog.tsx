import { useEffect, useState } from "react";
import { Link } from "wouter";
import { readApp } from "@/api/calls";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { settingsAddress } from "@/settings/map";
import { text } from "@/text";
import { since } from "./since";
import { VersionPieces } from "./version-pieces";
import { type Version, versions } from "./versions";

interface FreshDialogProps {
  open: boolean;
  /** The version that the person had before. */
  seen: string | null;
  onClose(): void;
}

/** Opens by itself once after an update, for whoever has just pressed for it (`use-fresh.ts`). */
export function FreshDialog({ open, seen, onClose }: FreshDialogProps) {
  const [news, setNews] = useState<Version[]>([]);
  useEffect(() => {
    if (open) readApp().then(({ version }) => setNews(since(versions, seen ?? undefined, version)), () => setNews(versions.slice(0, 1)));
  }, [open, seen]);
  const words = text.fresh;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={words.updated}
      description={news[0] ? words.version(news[0].version) : undefined}
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={onClose}>
            {words.done}
          </Button>
          <Button asChild variant="ghost">
            <Link href={settingsAddress("fresh")}>{words.all}</Link>
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-7">
        {news.map((version, at) => (
          <section key={version.version} aria-label={words.version(version.version)}>
            {at > 0 ? <h3 className="mb-3.5 border-t pt-5 text-small text-muted-foreground">{words.version(version.version)}</h3> : null}
            <VersionPieces version={version} />
          </section>
        ))}
      </div>
    </Dialog>
  );
}
