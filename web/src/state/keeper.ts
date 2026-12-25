import type { NewBegun } from "@/api/calls";
import type { Attachment, Begun, Choice, Version } from "@/api/types";
import { createStore, type Store } from "./store";

/** What was begun in a field, with what was chosen beside it. */
export interface Draft {
  id: string;
  words: string;
  /** Those that have arrived on the Mac. */
  files: readonly Attachment[];
  choice?: Choice;
  version: Version;
  /** The version that the Mac has, as far as this page has heard. */
  seen?: Version;
}

export type Written = Partial<Pick<Draft, "words" | "files" | "choice">>;

/** What the Mac does not have yet, for the next page in this place. */
export interface Unsaved {
  drafts: Record<string, Draft>;
  /** Sent or emptied, and the Mac has not heard of it. */
  ending: string[];
}

/** Everything it needs from outside, so that tests can stand in for the Mac. */
export interface Wires {
  /** A name for this page that no other has. */
  page: string;
  newId(): string;
  keep(id: string, begun: NewBegun, farewell: boolean): Promise<Begun>;
  end(id: string, farewell: boolean): Promise<unknown>;
  /** Why the Mac has said no. Nothing when it could not be reached. */
  whyNot(error: unknown): string | undefined;
  /** The chat that a field belongs to. The field of a new chat belongs to none. */
  chatOf(place: string): string | undefined;
  placeOf(begun: Begun): string;
  /** The chat stands in a window of its own, and there its words are. */
  isElsewhere(place: string): boolean;
  /** What stands in this field was changed from outside. */
  changed(place: string, draft: Draft | undefined): void;
}

/** After the last key, and at the latest when somebody writes without any pause. */
const PAUSE = 1000;
const LONGEST = 5000;
/** The Mac could not be reached. */
const AGAIN = 5000;

const isSame = (one: Version | undefined, other: Version | undefined) => one?.page === other?.page && one?.change === other?.change;

const idsOf = (files: readonly Attachment[]) => files.map(({ id }) => id);

const contentOf = ({ words, files, choice }: Pick<Draft, "words" | "files" | "choice">) =>
  JSON.stringify([words, idsOf(files), choice]);

/** There is something that could be lost. What was only chosen beside an empty field is no loss. */
export const isBegun = ({ words, files }: Pick<Draft, "words" | "files">) => words.trim() !== "" || files.length > 0;

const isSaved = ({ version, seen }: Draft) => isSame(version, seen);

export interface Keeper {
  /** By the place of the field. */
  drafts: Store<Readonly<Record<string, Draft>>>;
  write(place: string, what: Written): void;
  /**
   * Something is about to come of it, and the Mac ends it in the same moment under this name. Until that is known here the words
   * stay: the answer may get lost.
   */
  offer(place: string): string | undefined;
  /** Nothing has come of it, as far as anybody here knows. `isSure`: the Mac has said so itself. */
  withdraw(id: string, isSure: boolean): void;
  /**
   * A message or a chat comes of it, so it leaves the field. Gives the name under which the Mac knows it, for the Mac to end
   * it in the same moment.
   */
  take(place: string): string | undefined;
  /** It has left the field, and nothing has come of it. */
  end(id: string): void;
  /** Sent or ended from here. For a moment the Mac may still speak of it as of something that waits. */
  isOver(id: string): boolean;
  /** Its chat goes out into a window of its own, and there it is gone on with. */
  handOver(place: string): Draft | undefined;
  /** Everything that the Mac has, after each change. */
  hear(all: readonly Begun[]): void;
  /** Another one of the same chat comes into the field, and what stands there now waits in its place. */
  swap(place: string, other: Begun): Promise<boolean>;
  /** At once. `farewell`: the page goes away, and nobody waits for an answer. */
  save(farewell?: boolean): void;
  /** What a page before this one could not bring to the Mac. */
  goOnWith(left: Unsaved): void;
  unsaved(): Unsaved | undefined;
  version(): Version;
}

export function createKeeper(wires: Wires): Keeper {
  const drafts = createStore<Readonly<Record<string, Draft>>>({});
  /** This page has ended them. The Mac may speak of them for another moment. */
  const over = new Set<string>();
  /** Something is about to come of them. */
  const offered = new Set<string>();
  /** Something was to come of them, and the answer got lost. If the Mac still has them, nothing has. */
  const unsure = new Set<string>();
  /** Of these the Mac has not heard yet. */
  const ending = new Set<string>();
  /** What the Mac has told by itself, as far as this page has looked at it. */
  let known = new Map<string, Version>();
  /** On their way to the Mac, by their names. */
  const going = new Map<string, Promise<boolean>>();
  /** The Mac does not want these at all, and asking again would not help. */
  const refused = new Map<string, Version>();
  /** Sent as a last word. A page may say farewell several times before it is gone, or stay after all. */
  const farewells = new Map<string, Version>();
  let changes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Since then something is not saved. */
  let since: number | undefined;

  const version = (): Version => ({ page: wires.page, change: (changes += 1) });

  function put(place: string, draft: Draft | undefined) {
    const { [place]: _before, ...others } = drafts.get();
    drafts.set(draft ? { ...others, [place]: draft } : others);
  }

  /** It is over on the Mac, and what stands here is something else by now. */
  const underNewName = (draft: Draft): Draft => ({ ...draft, id: wires.newId(), seen: undefined });

  function write(place: string, what: Written) {
    const before = drafts.get()[place];
    const had = before ?? { id: wires.newId(), words: "", files: [] };
    const next: Draft = { ...had, ...what, version: version() };
    if (contentOf(had) === contentOf(next)) return;
    if (before && isBegun(before) && !isBegun(next)) {
      forget(before);
      put(place, underNewName(next));
    } else put(place, next);
    soon();
  }

  function forget({ id, seen }: Draft) {
    over.add(id);
    if (seen || going.has(id)) ending.add(id);
  }

  function adopt(place: string, { id, words, files = [], choice, version: seen }: Begun) {
    const draft: Draft = { id, words, files, choice, version: seen, seen };
    put(place, draft);
    wires.changed(place, draft);
  }

  function hear(all: readonly Begun[]) {
    const news = all.filter(({ id, version }) => !isSame(version, known.get(id)));
    const isGone = (id: string) => known.has(id) && !all.some((one) => one.id === id);
    for (const [place, draft] of Object.entries(drafts.get())) {
      if (!isGone(draft.id)) continue;
      // Sent or emptied on another device. What was written here since then is not in that.
      if (!isSaved(draft) || offered.has(draft.id) || unsure.has(draft.id)) put(place, underNewName(draft));
      else {
        put(place, undefined);
        wires.changed(place, undefined);
      }
    }
    known = new Map(all.map(({ id, version }) => [id, version]));
    for (const id of unsure) if (known.has(id)) unsure.delete(id);
    // Of several for one empty field it is the last one.
    for (const begun of news.toReversed()) {
      if (begun.choice?.kind === "unsent" || over.has(begun.id)) continue;
      const place = wires.placeOf(begun);
      const draft = drafts.get()[place];
      // It is news again as soon as that window is closed.
      if (wires.isElsewhere(place)) known.delete(begun.id);
      else if (draft?.id === begun.id) meet(place, draft, begun);
      else if (!draft || !isBegun(draft)) adopt(place, begun);
    }
    // What others do does not put off what is about to be saved here.
    if (timer === undefined) soon();
  }

  /** The Mac speaks of what stands in this field. */
  function meet(place: string, draft: Draft, begun: Begun) {
    const { page, change } = begun.version;
    const { version, seen } = draft;
    if (page === version.page) {
      // A page that was loaded anew may have packed less than it had saved.
      if (change > version.change) adopt(place, begun);
      else if (seen?.page !== page || change > seen.change) put(place, { ...draft, seen: begun.version });
    } else if (isSaved(draft)) adopt(place, begun);
    // Otherwise somebody else has gone on with it as well, and the Mac says so when this one comes.
  }

  const isWaiting = (draft: Draft) => isBegun(draft) && !isSaved(draft) && !isSame(draft.version, refused.get(draft.id));

  const isAllThere = (place: string) => {
    const draft = drafts.get()[place];
    return !draft || !isBegun(draft) || isSaved(draft);
  };

  /** Brings it as it is now, one request after another. False when the Mac cannot be reached or does not want it. */
  async function bring(place: string): Promise<boolean> {
    for (;;) {
      const draft = drafts.get()[place];
      if (!draft || !isWaiting(draft)) return isAllThere(place);
      if (!(await (going.get(draft.id) ?? send(place, draft, false)))) return false;
    }
  }

  /** Gives whether it is worth to go on. */
  function send(place: string, { id, words, files, choice, version, seen }: Draft, farewell: boolean): Promise<boolean> {
    const begun: NewBegun = { chatId: wires.chatOf(place), words, files: idsOf(files), choice, version, seen };
    const told = wires.keep(id, begun, farewell).then(
      (kept) => {
        const now = drafts.get()[place];
        if (now?.id === id) meet(place, now, kept);
        // It would be sent over and over.
        if (!isSame(kept.version, version)) refused.set(id, version);
        return true;
      },
      (error) => {
        const why = wires.whyNot(error);
        const now = drafts.get()[place];
        if (why === undefined) {
          farewells.delete(id);
          later();
          return false;
        }
        // Both have gone on with it, or it was sent meanwhile: these words are another one now.
        if (why !== "over" && why !== "elsewhere") refused.set(id, version);
        else if (now?.id === id) put(place, underNewName(now));
        return true;
      },
    );
    const done = told.finally(() => going.get(id) === done && going.delete(id));
    going.set(id, done);
    return done;
  }

  function tellEnd(id: string, farewell: boolean) {
    void wires.end(id, farewell).then(
      () => ending.delete(id),
      (error) => {
        if (wires.whyNot(error) !== undefined) ending.delete(id);
        else later();
      },
    );
  }

  function save(farewell = false) {
    clearTimeout(timer);
    timer = undefined;
    since = undefined;
    for (const id of ending) tellEnd(id, farewell);
    for (const [place, draft] of Object.entries(drafts.get())) {
      if (!farewell) void bring(place);
      // Nobody will be there to send the rest when the one on its way has arrived.
      else if (isWaiting(draft) && !isSame(draft.version, farewells.get(draft.id))) {
        farewells.set(draft.id, draft.version);
        void send(place, draft, true);
      }
    }
  }

  function soon() {
    if (ending.size === 0 && !Object.values(drafts.get()).some(isWaiting)) return;
    since ??= Date.now();
    clearTimeout(timer);
    timer = setTimeout(save, Math.max(0, Math.min(PAUSE, since + LONGEST - Date.now())));
  }

  function later() {
    timer ??= setTimeout(save, AGAIN);
  }

  return {
    drafts,
    write,
    offer(place) {
      const draft = drafts.get()[place];
      if (draft) offered.add(draft.id);
      return draft?.id;
    },
    withdraw(id, isSure) {
      offered.delete(id);
      if (!isSure) unsure.add(id);
    },
    take(place) {
      const draft = drafts.get()[place];
      if (!draft || !isBegun(draft)) return undefined;
      over.add(draft.id);
      put(place, { ...underNewName(draft), words: "", files: [], version: version() });
      return draft.seen || going.has(draft.id) ? draft.id : undefined;
    },
    end(id) {
      over.add(id);
      ending.add(id);
      save();
    },
    isOver: (id) => over.has(id),
    handOver(place) {
      const draft = drafts.get()[place];
      put(place, undefined);
      if (draft) known.delete(draft.id);
      return draft;
    },
    hear,
    async swap(place, other) {
      if (!(await bring(place)) || !isAllThere(place)) return false;
      adopt(place, other);
      return true;
    },
    save,
    goOnWith({ drafts: left, ending: ends }) {
      for (const draft of Object.values(left)) if (draft.seen) known.set(draft.id, draft.seen);
      drafts.set({ ...left, ...drafts.get() });
      for (const id of ends) {
        over.add(id);
        ending.add(id);
      }
      soon();
    },
    unsaved() {
      const isLeft = (draft: Draft) => (isBegun(draft) ? !isSaved(draft) : draft.choice !== undefined);
      const left = Object.fromEntries(Object.entries(drafts.get()).filter(([, draft]) => isLeft(draft)));
      return Object.keys(left).length > 0 || ending.size > 0 ? { drafts: left, ending: [...ending] } : undefined;
    },
    version,
  };
}
