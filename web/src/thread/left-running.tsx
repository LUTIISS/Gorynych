import { Server } from "lucide-react";
import { useState } from "react";
import { endLeft } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Left } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Place } from "@/servers/place";
import { useShowServers } from "@/servers/show";
import { useProjectHere } from "@/servers/site";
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
  const show = useShowServers();
  const projectId = useProjectHere();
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
        {show ? (
          <button
            type="button"
            title={words.all}
            onClick={show}
            // A finger finds it above its words. Below them, on a phone, are the addresses.
            className="relative z-1 min-w-0 truncate rounded-sm hover:underline pointer-coarse:-mt-6.5 pointer-coarse:pt-6.5"
          >
            {words.runs(name)}
          </button>
        ) : (
          <span className="min-w-0 truncate">{words.runs(name)}</span>
        )}
        {ports.map((port) => (
          <Place key={port} port={port} projectId={projectId} />
        ))}
      </p>
      <Button variant="ghost" size="compact" disabled={asked} aria-label={words.stopOf(name)} onClick={() => void stop()}>
        {words.stop}
      </Button>
    </li>
  );
}
