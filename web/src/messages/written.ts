import type { Element, ElementContent, Root, RootContent } from "hast";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { legible } from "@/lib/legible";
import { isWebLink } from "@/lib/link";

type Node = RootContent | ElementContent;

/** Taken apart in the same way as on the page, so that nothing else is copied than what was read. */
function read(source: string): Root {
  let tree: Root = { type: "root", children: [] };
  // It draws nothing here: called as a function it only hands over what it has read.
  ReactMarkdown({ children: legible(source), remarkPlugins: [remarkGfm], rehypePlugins: [() => (read: Root) => void (tree = read)] });
  return tree;
}

export const inHtml = (words: string) => words.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);

const KEPT = /^(?:p|h[1-6]|strong|em|del|ul|ol|li|blockquote|pre|code|thead|tbody|tr|th|td)$/;

/**
 * For whoever shows letters in bold and tables as tables: a document, a letter, a page of notes. HTML that an agent has
 * written stays text, and no picture comes along: its owner would hear that the answer is being read.
 */
export const formatted = (source: string): string => read(source).children.map(html).join("").trim();

function html(node: Node): string {
  if ("value" in node) return inHtml(node.value);
  if (node.type !== "element") return "";
  const { tagName, properties, children } = node;
  const inside = children.map(html).join("");
  if (tagName === "a" || tagName === "img") {
    const address = String(properties.href ?? properties.src ?? "");
    const words = tagName === "img" ? inHtml(String(properties.alt || address)) : inside;
    return isWebLink(address) ? `<a href="${inHtml(address)}">${words}</a>` : words;
  }
  if (tagName === "input") return tick(node);
  if (tagName === "br" || tagName === "hr") return `<${tagName}>`;
  if (tagName === "pre") return `<pre>${inside.replace(/\n<\/code>$/, "</code>")}</pre>`;
  // A table without lines is hard to read in a letter, and nothing of our own look goes with it.
  if (tagName === "table") return `<table border="1" style="border-collapse: collapse">${inside}</table>`;
  const start = tagName === "ol" && Number(properties.start) > 1 ? ` start="${Number(properties.start)}"` : "";
  return KEPT.test(tagName) ? `<${tagName}${start}>${inside}</${tagName}>` : inside;
}

const tick = ({ properties }: Element) => (properties.checked ? "☑" : "☐");

/** Only the words, for a place that would show the marks of Markdown as they are. */
export const bare = (source: string): string => blocks(read(source).children, "\n\n");

const BLOCKS = /^(?:p|h[1-6]|ul|ol|blockquote|pre|table|hr|section|div)$/;
const isBlock = (node: Node): node is Element => node.type === "element" && BLOCKS.test(node.tagName);

/** What stands between two blocks is one of its own. */
function blocks(nodes: Node[], gap: string): string {
  const parts: string[] = [];
  let line: Node[] = [];
  const endLine = () => {
    parts.push(inLine(line));
    line = [];
  };
  for (const node of nodes) {
    if (!isBlock(node)) {
      line.push(node);
      continue;
    }
    endLine();
    parts.push(block(node));
  }
  endLine();
  return parts.filter((part) => part !== "").join(gap);
}

function block(node: Element): string {
  const { tagName, children } = node;
  const elements = (of: Element, name: RegExp) => of.children.filter((one): one is Element => one.type === "element" && name.test(one.tagName));
  switch (tagName) {
    case "ul":
    case "ol": {
      const first = Number(node.properties.start ?? 1);
      const items = elements(node, /^li$/).map((item, place) => {
        const words = blocks(item.children, "\n");
        const sign = tagName === "ol" ? `${first + place}. ` : /^[☐☑]/.test(words) ? "" : "• ";
        // What goes on in the next line stands under the words, not under their sign.
        return sign + words.replace(/\n(?=.)/g, `\n${" ".repeat(sign.length || 2)}`);
      });
      return items.join("\n");
    }
    case "table": {
      // Goes into the cells of a table of its own, and can be read where there are none.
      const rows = elements(node, /^t(?:head|body)$/).flatMap((part) => elements(part, /^tr$/));
      return rows.map((row) => elements(row, /^t[hd]$/).map(({ children }) => inLine(children)).join("\t")).join("\n");
    }
    case "pre":
      return children.map(raw).join("").replace(/\n$/, "");
    case "blockquote":
    case "section":
    case "div":
      return blocks(children, "\n\n");
    default:
      return inLine(children);
  }
}

const raw = (node: Node): string => ("value" in node ? node.value : node.type === "element" ? node.children.map(raw).join("") : "");

function inLine(nodes: Node[]): string {
  const words = nodes.map((node): string => {
    // Where a line of the source ends says nothing, on the page as well.
    if ("value" in node) return node.value.replace(/\n/g, " ");
    if (node.type !== "element") return "";
    const { tagName, properties, children } = node;
    if (tagName === "br") return "\n";
    if (tagName === "input") return tick(node);
    if (tagName === "code") return raw(node);
    const inside = tagName === "img" ? String(properties.alt ?? "") : inLine(children);
    const address = String(properties.href ?? properties.src ?? "");
    // Without its address a link would only be a word.
    return isWebLink(address) && !address.endsWith(inside || " ") ? `${inside} (${address.replace(/^mailto:/, "")})`.trim() : inside;
  });
  return words.join("").replace(/\n +/g, "\n").trim();
}
