import { Server } from "lucide-react";
import { useState } from "react";
import { endLeft } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Left } from "@/api/types";
import { Button } from "@/components/ui/button";
import { onThisMac } from "@/lib/link";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

const none: Left[] = [];

/** What agents of this chat have started and what goes on without them. Nobody ends it but the person: it may be in use. */
export function LeftRunning({ chatId }: { chatId: string }) {
  const all = useData((data) => data.left);
  const here = all.some((one) => one.chatId === chatId) ? all.filter((one) => one.chatId === chatId) : none;
  if (here.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1">
      {here.map((one) => (
        <Line key={one.id} left={one} />
      ))}
    </ul>
  );
}

function Line({ left: { id, name, ports = [] } }: { left: Left }) {
  const [asked, setAsked] = useState(false);
  const words = text.left;

  const stop = async () => {
    setAsked(true);
    try {
      await endLeft(id);
    } catch (error) {
      showNotice(words.failed(name, problemText(error)));
      setAsked(false);
    }
  };

  return (
    <li
      aria-label={words.label(name)}
      className="flex items-center gap-2.5 rounded-xl border bg-card py-1 ps-3.5 pe-1 text-small text-soft-foreground"
    >
      <Server className="size-4 shrink-0 text-muted-foreground" />
      <p className="flex min-w-0 flex-1 flex-wrap gap-x-2 py-1.5">
        <span className="min-w-0 truncate">{words.runs(name)}</span>
        {ports.map((port) => (
          <Place key={port} port={port} />
        ))}
      </p>
      <Button variant="ghost" size="compact" disabled={asked} aria-label={words.stopOf(name)} onClick={() => void stop()}>
        {words.stop}
      </Button>
    </li>
  );
}

/** On a phone `localhost` is the phone, and there would be nobody. */
function Place({ port }: { port: number }) {
  const place = `localhost:${port}`;
  if (!onThisMac()) return <span className="text-muted-foreground tabular-nums">{place}</span>;
  return (
    <a href={`http://${place}`} target="_blank" rel="noreferrer" className="rounded-sm text-primary-text tabular-nums hover:underline pointer-coarse:-my-3.25 pointer-coarse:py-3.25">
      {place}
    </a>
  );
}
