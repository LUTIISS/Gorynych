import { type ReactNode, useEffect, useRef, useState } from "react";
import { readPaperText } from "@/api/calls";
import { Problem } from "@/api/request";
import type { PaperText, Sight, Why } from "@/api/types";
import { Markdown } from "@/thread/markdown";
import { text as words } from "@/text";
import { CodeView } from "./code";
import type { OpenPaper } from "./desk";
import { Foot, Note, useSelectedIn } from "./foot";
import { useMayPull } from "./pull";
import { Coming, NotShown } from "./states";
import { type ReadPlace, useReadPlace } from "./use-read-place";

interface WrittenProps extends ReadPlace {
  chatId: string;
  sight: Sight;
  goal: OpenPaper["goal"];
  /** What else stands in the foot. */
  foot?: ReactNode;
}

type Read = { version: string } & ({ said: PaperText } | { why: Why | "no_connection" });

/** Those that were read a moment ago, by chat, path and version: whoever goes from one to another and back does not wait. */
const lately = new Map<string, PaperText>();
const MOST = 12;

/** What is written in a file: a text as it is read, a program with its colours and lines. */
export function Written({ chatId, sight, goal, foot, ...reading }: WrittenProps) {
  const { path, name, kind, version } = sight;
  const [read, setRead] = useState<Read | undefined>(() => {
    const said = lately.get(`${chatId} ${path} ${version}`);
    return said && { version, said };
  });
  useEffect(() => {
    if (read?.version === version && "said" in read) return;
    const asked = new AbortController();
    readPaperText(chatId, path, asked.signal).then(
      (said) => {
        lately.set(`${chatId} ${path} ${version}`, said);
        if (lately.size > MOST) lately.delete(lately.keys().next().value!);
        setRead({ version, said });
      },
      (error) => {
        if (asked.signal.aborted) return;
        const code = error instanceof Problem ? error.code : "";
        setRead({ version, why: code in words.papers.why ? (code as Why) : "no_connection" });
      },
    );
    return () => asked.abort();
  }, [chatId, path, version]);

  // An older text stays until the newer one is there.
  if (!read) return <Coming />;
  if ("why" in read) return <NotShown why={read.why} />;
  const { text, cut } = read.said;
  if (text.trim() === "") return <Empty />;
  return (
    <>
      {(kind === "markdown" || kind === "text") && text.length < LONGEST ? (
        <Prose name={name} {...reading}>
          {kind === "markdown" ? <Markdown source={text} /> : <div className="whitespace-pre-wrap wrap-anywhere">{text}</div>}
        </Prose>
      ) : (
        <CodeView name={name} text={laidOut(name, text)} goal={goal} foot={foot} {...reading} />
      )}
      {cut ? <Note>{words.papers.cut}</Note> : null}
    </>
  );
}

/** Longer ones are shown line by line, like a program: all at once they would stop a phone. */
const LONGEST = 250_000;

/** What a program has written in one line for another program. */
function laidOut(name: string, text: string): string {
  if (!/\.(json|map|webmanifest)$/i.test(name) || text.length > 1_000_000 || text.trimEnd().includes("\n")) return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** Words as they are read: in lines that are not longer than the eye likes them. */
function Prose({ name, children, ...reading }: ReadPlace & { name: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useMayPull(() => (box.current?.scrollTop ?? 0) <= 0);
  useReadPlace(box, reading);
  const about = useSelectedIn(box);
  return (
    <>
      <div
        ref={box}
        role="region"
        aria-label={name}
        tabIndex={0}
        data-reads
        className="scroller quiet-scrollbar min-h-0 flex-1 bg-card px-5 pt-5 pb-10 -outline-offset-2"
      >
        <div className="mx-auto max-w-read">{children}</div>
      </div>
      <Foot about={about} />
    </>
  );
}

function Empty() {
  return <p className="flex-1 bg-card p-5 text-small text-muted-foreground">{words.papers.nothing}</p>;
}
