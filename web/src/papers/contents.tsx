import { useEffect, useRef, useState } from "react";
import { lookInside } from "@/api/calls";
import { Problem } from "@/api/request";
import type { PaperInside, Sight, Why } from "@/api/types";
import { sizeText } from "@/lib/size";
import { text } from "@/text";
import { Foot } from "./foot";
import { KindIcon } from "./kinds";
import { MiddleName } from "./middle-name";
import { useMayPull } from "./pull";
import { Coming, NotShown } from "./states";
import { useOpenPaper } from "./use-open";
import { type ReadPlace, useReadPlace } from "./use-read-place";

interface ContentsProps extends ReadPlace {
  chatId: string;
  sight: Sight;
}

type Read = { said: PaperInside } | { why: Why | "no_connection" };

/** What lies in a folder or in an archive. A file of a folder opens from here, one in an archive is only named. */
export function Contents({ chatId, sight: { path, version }, ...reading }: ContentsProps) {
  const [read, setRead] = useState<Read>();
  useEffect(() => {
    const asked = new AbortController();
    lookInside(chatId, path, asked.signal).then(
      (said) => setRead({ said }),
      (error) => {
        if (asked.signal.aborted) return;
        const code = error instanceof Problem ? error.code : "";
        setRead({ why: code in text.papers.why ? (code as Why) : "no_connection" });
      },
    );
    return () => asked.abort();
  }, [chatId, path, version]);
  if (!read) return <Coming />;
  if ("why" in read) return <NotShown why={read.why} />;
  return <Entries chatId={chatId} inside={read.said} {...reading} />;
}

function Entries({ chatId, inside: { entries, more }, ...reading }: ReadPlace & { chatId: string; inside: PaperInside }) {
  const box = useRef<HTMLDivElement>(null);
  const open = useOpenPaper(chatId);
  useMayPull(() => (box.current?.scrollTop ?? 0) <= 0);
  useReadPlace(box, reading);
  const words = text.papers.inside;
  if (entries.length === 0) return <p className="flex-1 bg-card p-5 text-small text-muted-foreground">{words.empty}</p>;
  return (
    <>
      <div ref={box} className="scroller quiet-scrollbar min-h-0 flex-1 bg-card px-2 py-2">
        <ul aria-label={words.title}>
          {entries.map(({ path, name, kind, size }) => {
            const at = name.lastIndexOf("/") + 1;
            const line = (
              <>
                <KindIcon kind={kind} className="size-4 shrink-0 text-muted-foreground" />
                {at > 0 ? <span className="max-w-1/2 shrink-0 truncate text-muted-foreground">{name.slice(0, at)}</span> : null}
                <MiddleName name={name.slice(at)} className="flex-1" />
                {size === undefined ? null : (
                  <span className="shrink-0 text-small text-muted-foreground tabular-nums">{sizeText(size)}</span>
                )}
              </>
            );
            const look = "flex min-h-control w-full items-center gap-2.5 rounded-lg px-2.5 text-start";
            return (
              <li key={name}>
                {path === undefined ? (
                  <div className={look}>{line}</div>
                ) : (
                  <button type="button" onClick={() => open({ path, name, kind })} className={`${look} hover:bg-hover`}>
                    {line}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {more ? <p className="px-2.5 pt-2 pb-3 text-small text-muted-foreground">{words.more(more)}</p> : null}
      </div>
      <Foot />
    </>
  );
}
