import { Square, SquareCheck } from "lucide-react";
import { type ComponentProps, memo } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "@/thread/code-block";
import { text } from "@/text";

type Props<Tag extends keyof React.JSX.IntrinsicElements> = ComponentProps<Tag> & ExtraProps;

const isWebLink = (href: string | undefined) => href !== undefined && /^(https?:\/\/|mailto:)/i.test(href);

/** Agents often link to files on the Mac. From here they cannot be opened, so only links to the web are links. */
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

const components: Components = {
  a: Link,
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

/** HTML in the text of an agent is shown as text and never becomes part of the page. */
export const Markdown = memo(function Markdown({ source }: { source: string }) {
  return (
    <div className="prose">
      <ReactMarkdown remarkPlugins={plugins} components={components}>
        {source}
      </ReactMarkdown>
    </div>
  );
});
