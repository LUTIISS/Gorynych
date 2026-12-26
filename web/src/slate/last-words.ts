import type { Chat, ChatEvent } from "@/api/types";

/** What was said last, in one paragraph and without the marks of its writing, as in a notice of the app (`short` in apps/server/src/news.rs). */
export function lastWords(events: ChatEvent[]): string | undefined {
  const body = events.findLast((event) => event.body.kind === "answer")?.body;
  if (body?.kind !== "answer") return undefined;
  const lines = body.text
    .replace(/```[\s\S]*?(```|$)/g, "")
    .split("\n")
    .map((line) => line.replace(/^[#>\s*-]+/, "").trim());
  return lines.filter(Boolean).join(" ").replaceAll("**", "").replaceAll("`", "") || undefined;
}

/** Whom the person has spoken to last, as when a notice is answered (`say_again` in the core). */
export function lastTo({ members }: Chat, events: ChatEvent[]): string[] {
  const body = events.findLast((event) => event.body.kind === "user")?.body;
  const all = members.map(({ id }) => id);
  const heard = body?.kind === "user" ? all.filter((id) => body.to.includes(id)) : [];
  return heard.length > 0 ? heard : all;
}
