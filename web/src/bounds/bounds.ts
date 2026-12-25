import type { Bounds, BoundsOfAll, Chat, Finish, Never, Provider } from "@/api/types";

/** Where they are set. In the form of a new chat they wait for the chat, and come to the Mac together with it. */
export type Place = "everywhere" | `projects/${string}` | `chats/${string}` | "new";

/** From the nearest place to the widest. What one of them does not set comes from the next. */
export type Chain = readonly [Place, ...Place[]];

/** The road of a task, from its beginning to its end. */
export const lines = ["files", "commit", "branch", "draft", "ready"] as const satisfies readonly Finish[];
export type Line = (typeof lines)[number];

/** The words of the person that fit in, as the core takes them (crates/core/src/bounds.rs). */
export const LONGEST_WORDS = 4000;

/** What can be left alone, the weightiest first. */
export const nevers = [
  "main",
  "lose",
  "keys",
  "comments",
  "publish",
  "money",
  "packages",
  "web",
] as const satisfies readonly Never[];

/** These come along with a line, as in the core: whoever draws one wants somebody to look before it goes further. */
const WITH_A_LINE: readonly Never[] = ["main", "lose", "keys", "comments", "publish", "money"];

/** Antigravity opens files and pages without asking the app, so there these two are held by words alone. */
const ONLY_SAID: Partial<Record<Provider, readonly Never[]>> = { antigravity: ["keys", "web"] };

/** Those who are only told about it, among these programs. */
export const onlySaidTo = (what: Never, providers: readonly Provider[]) =>
  [...new Set(providers)].filter((provider) => ONLY_SAID[provider]?.includes(what));

/** Claude Code and Codex are started so that they ask about everything. This one does what its own settings allow, and says nothing. */
export const hasOwnRules = (providers: readonly Provider[]) => providers.includes("antigravity");

export const NONE: Bounds = {};

export const chainOfChat = ({ id, projectId }: Pick<Chat, "id" | "projectId">): Chain => [`chats/${id}`, `projects/${projectId}`, "everywhere"];
export const chainOfProject = (projectId: string): Chain => [`projects/${projectId}`, "everywhere"];
export const chainOfNewChat = (projectId: string | undefined): Chain => (projectId ? ["new", ...chainOfProject(projectId)] : ["new", "everywhere"]);
export const EVERYWHERE: Chain = ["everywhere"];

/** What a dialog in the address is about: a chat, a project, or the form of a new chat in a project. Without anything, all of them. */
export const subjectOf = ([nearest, above]: Chain): string | undefined => {
  if (nearest === "everywhere") return undefined;
  return nearest === "new" ? `new/${above?.startsWith("projects/") ? idOf(above) : ""}` : nearest;
};

export function chainOf(subject: string | null, chats: Chat[]): Chain | undefined {
  if (!subject) return EVERYWHERE;
  const [kind, id = ""] = [subject.split("/")[0], subject.slice(subject.indexOf("/") + 1)];
  if (kind === "new") return chainOfNewChat(id || undefined);
  if (kind === "projects") return chainOfProject(id);
  const chat = chats.find((one) => one.id === id);
  return chat && chainOfChat(chat);
}

export const idOf = (place: Place) => place.slice(place.indexOf("/") + 1);

export function ownOf(all: BoundsOfAll, place: Place): Bounds {
  if (place.startsWith("projects/")) return all.projects[idOf(place)] ?? NONE;
  if (place.startsWith("chats/")) return all.chats[idOf(place)] ?? NONE;
  return place === "everywhere" ? all.everywhere : NONE;
}

/** Nothing that is not set stays in them. */
export function tidy({ finish, never, words }: Bounds): Bounds {
  const said = Object.entries(never ?? {}).filter(([, on]) => on !== undefined);
  return {
    ...(finish && { finish }),
    ...(said.length > 0 && { never: Object.fromEntries(said) }),
    ...(words?.trim() && { words: words.trim() }),
  };
}

export const isSet = (bounds: Bounds) => Object.keys(tidy(bounds)).length > 0;

export function withOwn(all: BoundsOfAll, place: Place, bounds: Bounds): BoundsOfAll {
  if (place === "everywhere") return { ...all, everywhere: tidy(bounds) };
  const kind = place.startsWith("projects/") ? "projects" : "chats";
  const { [idOf(place)]: _before, ...others } = all[kind];
  return { ...all, [kind]: isSet(bounds) ? { ...others, [idOf(place)]: tidy(bounds) } : others };
}

export interface InForce {
  finish: Finish;
  /** The place that has set it. Missing when nobody has. */
  from?: Place;
  /** What is left alone, in the order of `nevers`. */
  never: Never[];
  /** With a line the work is done on a branch of its own. Otherwise on the one that is there, also when that is main. */
  ownBranch: boolean;
  /** The words of all places, the widest first, as an agent is told them. */
  words: { place: Place; words: string }[];
}

/** What holds in the nearest place of the chain. */
export function inForce(chain: Chain, own: (place: Place) => Bounds): InForce {
  const from = chain.find((place) => own(place).finish);
  const finish = (from && own(from).finish) ?? "task";
  const said = (what: Never) => chain.map((place) => own(place).never?.[what]).find((on) => on !== undefined);
  const isOn = (what: Never) => said(what) ?? (finish !== "task" && WITH_A_LINE.includes(what));
  return {
    finish,
    from,
    never: nevers.filter(isOn),
    ownBranch: said("main") ?? true,
    words: chain.toReversed().flatMap((place) => {
      const { words } = own(place);
      return words ? [{ place, words }] : [];
    }),
  };
}

/** What a place has of its own goes one place up: its line takes the place of the one there, and its words stand under those there. */
export function raised(own: Bounds, above: Bounds): Bounds {
  return tidy({
    finish: own.finish ?? above.finish,
    never: { ...above.never, ...own.never },
    words: [above.words, own.words].filter(Boolean).join("\n"),
  });
}
