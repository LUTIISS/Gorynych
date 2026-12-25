/** As much of a tree of Markdown as is needed here. */
export interface Node {
  type: string;
  value?: string;
  url?: string;
  alt?: string;
  children?: Node[];
}

/** Comments that nobody sees, and tags with what stands in them. */
const TAGS = /<!--[\s\S]*?(?:-->|$)|<\/?([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^'"<>])*)>/gi;
const NUMBERS = /(^|[\s([{,;:])#(\d{1,9})(?![\w-])/g;
const LINKS = new Set(["link", "linkReference"]);
/** Their children are words, and no lines of their own. */
const LINES = new Set(["paragraph", "heading", "tableCell"]);

const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const plain = (words: string) => words.replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, name: string) => named[name]!);

function attribute(tag: string, name: string): string | undefined {
  const [, double, single, bare] = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag) ?? [];
  const value = double ?? single ?? bare;
  return value === undefined ? undefined : plain(value);
}

/** Pictures and breaks are what they are, and of everything else the words stay. */
function fromHtml(html: string): Node[] {
  const found: Node[] = [];
  let from = 0;
  const say = (words: string) => {
    // What is written in tags is laid out over several lines, and those mean nothing.
    const value = plain(words).replace(/\s+/g, " ");
    if (value.trim()) found.push({ type: "text", value });
  };
  for (const tag of html.matchAll(TAGS)) {
    say(html.slice(from, tag.index));
    from = tag.index + tag[0].length;
    const name = tag[1]?.toLowerCase();
    const src = name === "img" ? attribute(tag[2]!, "src") : undefined;
    if (src) found.push({ type: "image", url: src, alt: attribute(tag[2]!, "alt") ?? "" });
    else if (name === "br" || (name === "summary" && tag[0].startsWith("</"))) found.push({ type: "break" });
  }
  say(html.slice(from));
  return found;
}

function withNumbers(words: string, repository: string): Node[] {
  const found: Node[] = [];
  let from = 0;
  for (const { 0: whole, 1: before, 2: number, index } of words.matchAll(NUMBERS)) {
    const at = index + before!.length;
    if (at > from) found.push({ type: "text", value: words.slice(from, at) });
    found.push({ type: "link", url: `${repository}/issues/${number}`, children: [{ type: "text", value: `#${number}` }] });
    from = index + whole.length;
  }
  if (from === 0) return [{ type: "text", value: words }];
  return from < words.length ? [...found, { type: "text", value: words.slice(from) }] : found;
}

interface Around {
  /** The address of the repository, where a number means a task. Missing within a link, which leads somewhere else already. */
  repository?: string;
  inLine: boolean;
}

function tidy(node: Node, { repository, inLine }: Around): Node {
  if (!node.children) return node;
  const children = node.children.flatMap((child): Node[] => {
    if (child.type === "html") {
      const words = fromHtml(child.value ?? "");
      return inLine || words.length === 0 ? words : [{ type: "paragraph", children: words }];
    }
    if (child.type === "text") return repository ? withNumbers(child.value ?? "", repository) : [child];
    const isLink = LINKS.has(child.type);
    return [tidy(child, { repository: isLink ? undefined : repository, inLine: inLine || isLink || LINES.has(child.type) })];
  });
  return { ...node, children };
}

/**
 * What people write on GitHub, for a page that lets no HTML in: a template hides hints in comments, a pasted picture comes as a tag,
 * and `#12` means a task. `repository` is its address on the web.
 */
export const githubWords = ({ repository }: { repository: string }) => (tree: Node) => tidy(tree, { repository, inLine: false });
