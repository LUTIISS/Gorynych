import type { Element, ElementContent, Root, RootContent, Text } from "hast";
import type { Paper } from "@/api/types";

/** What stands around a name so closely that it is a part of a longer one: "a.md" in "data.md" and in "a.md.bak". */
const BEFORE = /[\p{L}\p{N}_./~\\-]$/u;
const BEHIND = /^(?:[\p{L}\p{N}_/-]|\.[\p{L}\p{N}])/u;

/** The text in pieces: words, and the files that are named between them. */
export function piecesOf(text: string, papers: readonly Paper[]): (string | Paper)[] {
  const pieces: (string | Paper)[] = [];
  let from = 0;
  while (from < text.length) {
    const found = nextIn(text, from, papers);
    if (!found) break;
    if (found.at > from) pieces.push(text.slice(from, found.at));
    pieces.push(found.paper);
    from = found.at + found.paper.said.length;
  }
  if (from < text.length) pieces.push(text.slice(from));
  return pieces;
}

/** The first name from here on, and of several at one place the longest. */
function nextIn(text: string, from: number, papers: readonly Paper[]): { at: number; paper: Paper } | undefined {
  let best: { at: number; paper: Paper } | undefined;
  for (const paper of papers) {
    const at = placeOf(paper.said, text, from);
    if (at === undefined || (best && at > best.at)) continue;
    if (!best || at < best.at || paper.said.length > best.paper.said.length) best = { at, paper };
  }
  return best;
}

function placeOf(said: string, text: string, from: number): number | undefined {
  for (let at = text.indexOf(said, from); at !== -1; at = text.indexOf(said, at + 1)) {
    if (!BEFORE.test(text.slice(Math.max(0, at - 2), at)) && !BEHIND.test(text.slice(at + said.length, at + said.length + 3))) return at;
  }
  return undefined;
}

/** An address is written with numbers instead of letters, by some agents and by the program that reads Markdown. */
function read(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
}

/** Under this name a piece of an answer says which file it is: the place in the list. */
export const MARK = "dataPaper";

/** Marks the files in an answer that has been read as Markdown. What stands in a block of code stays as it is. */
export function markPapers(papers: readonly Paper[]) {
  const mark = (paper: Paper, children: ElementContent[]): Element => ({
    type: "element",
    tagName: "span",
    properties: { [MARK]: papers.indexOf(paper) },
    children,
  });
  const inCode = (node: Element) => {
    const [only] = node.children;
    return only?.type === "text" ? papers.find(({ said }) => said === only.value.trim()) : undefined;
  };
  const behind = (address: unknown) => papers.find(({ said }) => read(said) === read(String(address)));

  const marked = (node: ElementContent): ElementContent[] => {
    if (node.type === "text") {
      return piecesOf(node.value, papers).map((piece): ElementContent =>
        typeof piece === "string" ? { type: "text", value: piece } : mark(piece, []),
      );
    }
    if (node.type !== "element" || node.tagName === "pre") return [node];
    const paper =
      node.tagName === "code" ? inCode(node) : node.tagName === "a" ? behind(node.properties.href) : node.tagName === "img" ? behind(node.properties.src) : undefined;
    // A link has words of its own, and they say more than the name of the file.
    if (paper) return [mark(paper, node.tagName === "a" ? node.children : [])];
    if (node.tagName !== "code" && node.tagName !== "a") node.children = node.children.flatMap(marked);
    return [node];
  };

  return () => (tree: Root) => {
    tree.children = tree.children.flatMap((node): RootContent[] => (isContent(node) ? marked(node) : [node]));
  };
}

const isContent = (node: RootContent): node is Element | Text => node.type === "element" || node.type === "text";
