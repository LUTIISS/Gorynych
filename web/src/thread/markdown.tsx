import { Square, SquareCheck } from "lucide-react";
import { type ComponentProps, memo, useMemo } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Paper } from "@/api/types";
import { PaperMark } from "@/papers/paper-name";
import { MARK, markPapers } from "@/papers/said";
import { CodeBlock } from "@/thread/code-block";
import { text } from "@/text";

type Props<Tag extends keyof React.JSX.IntrinsicElements> = ComponentProps<Tag> & ExtraProps;

const isWebLink = (href: string | undefined) => href !== undefined && /^(https?:\/\/|mailto:)/i.test(href);

/** Agents often link to files on the Mac. Those that are there have been marked before (`Marked`), any other is only its words. */
function Link({ href, children }: Props<"a">) {
  if (!isWebLink(href)) return <span title={href}>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** A picture from an address the agent has written would tell its owner that the answer is being read. */
function Picture({ src, alt }: Props<"img">) {
  const address = typeof src === "string" ? src : undefined;
  return <Link href={address}>{text.chat.image(alt ?? "")}</Link>;
}

function Table({ children }: Props<"table">) {
  return (
    // Scrolls inside itself, so the keyboard has to be able to reach it.
    <div role="region" aria-label={text.chat.table} tabIndex={0} className="overflow-x-auto rounded-lg border">
      <table className="min-w-full">{children}</table>
    </div>
  );
}

function Pre({ node }: Props<"pre">) {
  const code = node?.children[0];
  if (code?.type !== "element") return null;
  const names = code.properties.className;
  const language = Array.isArray(names) ? names.map(String).find((name) => name.startsWith("language-")) : undefined;
  const source = code.children.map((child) => (child.type === "text" ? child.value : "")).join("");
  return <CodeBlock source={source.replace(/\n$/, "")} language={language?.slice("language-".length)} />;
}

function TaskMark({ checked }: Props<"input">) {
  const Icon = checked ? SquareCheck : Square;
  return (
    <Icon
      role="img"
      aria-label={checked ? text.chat.checked : text.chat.unchecked}
      className="me-1.5 inline size-4 align-text-bottom text-muted-foreground"
    />
  );
}

/** A file that the Mac knows. Nothing else in an answer becomes a `span`. */
function Marked({ node, children }: Props<"span">) {
  const place = node?.properties[MARK];
  return typeof place === "number" ? <PaperMark place={place}>{children}</PaperMark> : <span>{children}</span>;
}

const components: Components = {
  a: Link,
  span: Marked,
  img: Picture,
  table: Table,
  pre: Pre,
  input: TaskMark,
  h1: ({ children }) => <h3>{children}</h3>,
  h2: ({ children }) => <h4>{children}</h4>,
  h3: ({ children }) => <h5>{children}</h5>,
  h4: ({ children }) => <h6>{children}</h6>,
  h5: ({ children }) => <h6>{children}</h6>,
};

const plugins = [remarkGfm];

/** Addresses stay as they were written: `Link` lets only those of the web become links, and `file:` leads to a file. */
const asWritten = (address: string) => address;

const NONE: readonly Paper[] = [];

interface MarkdownProps {
  source: string;
  /** The files that are named in it, for a place with `NamedPapers` around it. */
  papers?: readonly Paper[];
}

/** HTML in the text of an agent is shown as text and never becomes part of the page. */
export const Markdown = memo(function Markdown({ source, papers = NONE }: MarkdownProps) {
  const marks = useMemo(() => (papers.length > 0 ? [markPapers(papers)] : undefined), [papers]);
  return (
    <div className="prose">
      <ReactMarkdown remarkPlugins={plugins} rehypePlugins={marks} urlTransform={asWritten} components={components}>
        {source}
      </ReactMarkdown>
    </div>
  );
});
