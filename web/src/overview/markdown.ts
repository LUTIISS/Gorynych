import type { Brief, Item, Traces } from "@/api/types";
import { text } from "@/text";

interface Told {
  title: string;
  brief: Brief;
  traces: Traces | undefined;
}

const section = (name: string, lines: string[]) => (lines.length > 0 ? [`## ${name}`, lines.join("\n")] : []);
const plain = (item: Item) => `- ${item.text}`;
const ticked = (item: Item) => `- [${item.done ? "x" : " "}] ${item.text}`;

/** The overview of a chat as words of their own: for a colleague, for a task on GitHub, or for the next agent. */
export function asMarkdown({ title, brief, traces }: Told): string {
  const { lists, chat: words } = text.overview;
  return [
    `# ${title}`,
    brief.about,
    brief.stands && `**${brief.stands}**`,
    brief.outcome ?? "",
    ...section(lists.check, (brief.check ?? []).map(ticked)),
    ...section(lists.decide, (brief.decide ?? []).map(plain)),
    ...section(lists.left, brief.left.map(ticked)),
    ...section(lists.done, brief.done.map(plain)),
    ...section(lists.decided, brief.decided.map(plain)),
    ...section(words.behind, traces ? leftBehind(traces) : []),
  ]
    .filter(Boolean)
    .join("\n\n");
}

function leftBehind({ pull, commits, loose, branch }: Traces): string[] {
  const words = text.overview.chat;
  const isWorthABranch = branch !== undefined && commits.length + loose > 0;
  return [
    ...(pull ? [`- [${words.pull(pull.number)}](${pull.url})`] : []),
    ...(isWorthABranch ? [`- ${words.branch(`\`${branch}\``)}`] : []),
    ...commits.map(({ hash, subject }) => `- \`${hash}\` ${subject}`),
    ...(loose > 0 ? [`- ${words.loose(loose)}`] : []),
  ];
}
