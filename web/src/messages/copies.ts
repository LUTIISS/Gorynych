import type { ChatEvent } from "@/api/types";
import type { Both } from "@/lib/clipboard";
import type { Lane, Round } from "@/thread/rounds";
import { formatted, inHtml } from "./written";

/** The words among these events. What was done in between them has none. */
const said = (events: ChatEvent[]) =>
  events.flatMap(({ body }) => (body.kind === "answer" && body.text.trim() ? [body.text.trim()] : [])).join("\n\n");

/** All that a member has said in a round, as it was written. */
export const saidIn = ({ events }: Lane): string => said(events);

/** What stands under its last action, when there was something above as well: "I look at it first" is not worth telling others. */
export function outcomeOf({ events }: Lane): string | undefined {
  const last = events.findLastIndex(({ body }) => body.kind === "answer" && body.text.trim() !== "");
  const action = events.slice(0, last + 1).findLastIndex(({ body }) => body.kind === "tool" || body.kind === "ask");
  return said(events.slice(0, action + 1)) ? said(events.slice(action + 1)) : undefined;
}

export const isAnswered = ({ question, lanes }: Round) => question?.body.kind === "user" && lanes.some(saidIn);

/** What was asked, and under it every answer with the name of who has given it. */
export function wholeRound({ question, lanes }: Round, name: (memberId: string) => string): Both {
  const body = question?.body.kind === "user" ? question.body : { text: "", files: [] };
  const asked = [body.text, ...(body.files ?? []).map(({ name }) => name)].filter(Boolean).join("\n").split("\n");
  const answers = lanes.map((lane) => [name(lane.memberId), saidIn(lane)] as const).filter(([, words]) => words);
  return {
    text: [asked.map((line) => `> ${line}`.trimEnd()).join("\n"), ...answers.map(([who, words]) => `**${who}**\n\n${words}`)].join("\n\n"),
    html: [
      `<blockquote><p>${asked.map(inHtml).join("<br>")}</p></blockquote>`,
      ...answers.map(([who, words]) => `<p><strong>${inHtml(who)}</strong></p>${formatted(words)}`),
    ].join(""),
  };
}
