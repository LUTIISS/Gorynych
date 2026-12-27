import type {
  Account,
  Begun,
  BoundsOfAll,
  Brief,
  Bringing,
  Chat,
  ChatEvent,
  Copies,
  Digest,
  Fall,
  Left,
  Live,
  Login,
  Net,
  OtherMac,
  Project,
  Push,
  Repeat,
  Role,
  Room,
  Session,
  Settings,
  State,
  Update,
  Voice,
} from "@/api/types";
import { isElsewhere, macOf } from "@/macs/mark";
import { notInLine, type Outgoing, undelivered } from "./outbox";

/** A passage from far up in a chat, for as long as somebody looks at it. What stands between it and the newest events the page does not have. */
export interface Far {
  /** The event that was looked for. */
  around: number;
  /** None until the first answer has come. */
  events: ChatEvent[];
  more: boolean;
  status: History["status"];
}

/** The events of one chat the page holds: always an unbroken run that ends with the newest one. */
export interface History {
  events: ChatEvent[];
  /** The Mac has older ones. */
  more: boolean;
  /** The newest page has arrived. Before that `events` has only what the stream brought since the request. */
  loaded: boolean;
  status: "idle" | "loading" | "failed";
  /** `Chat.turned` when they were read. Once the chat has another one they are read anew, and until then these stay. */
  turned?: number;
  /** What has come since. It follows on what is still to be read, and not on these. */
  late?: ChatEvent[];
  far?: Far;
  /** Nobody looks at the chat. Agents may write in it for days, and of that it keeps only the end. */
  left?: boolean;
}

/** So many events of a chat the page holds before it lets go of the beginning. */
export const MOST_HELD = 500;
/** And so many stay then. */
export const KEPT = 200;

const turnedOf = ({ chats }: Data, chatId: string) => chats.find(({ id }) => id === chatId)?.turned ?? 0;

/** The person has gone back in this chat, here or on another device, and what the page holds of it is not the chat any more. */
export const isOutdated = (data: Data, chatId: string): boolean => {
  const held = data.history[chatId];
  return held !== undefined && (held.turned ?? 0) !== turnedOf(data, chatId);
};

export interface Data {
  /** The first snapshot has arrived. */
  ready: boolean;
  accounts: Account[];
  projects: Project[];
  /** Folders with context that all projects know. */
  sources: string[];
  /** How far agents go by themselves, as the Mac has it: state/bounds.ts knows what is on its way there. */
  bounds: BoundsOfAll;
  chats: Chat[];
  roles: Role[];
  repeats: Repeat[];
  /** What was begun and not sent, here and on other devices. */
  begun: Begun[];
  logins: Login[];
  /** As the Mac has them. */
  settings: Settings;
  /** What the Mac speaks. Undefined until it has said its first word. */
  language?: State["language"];
  /** Changed here and on their way to the Mac. They count at once. */
  wanted: Settings;
  voice: Voice;
  /** Conversations that are open in a terminal right now. */
  terminal: Session[];
  /** Other Macs. Their chats stand among those of this one, and carry a mark in their names (src/macs/mark.ts). */
  macs: OtherMac[];
  /** Everything from the terminal is being added, or was. */
  bringing?: Bringing;
  /** Since somebody has asked for them, or something was done with them. */
  copies?: Copies;
  /** What agents have left running. */
  left: Left[];
  /** Only while there is little on the disk of the Mac. */
  room?: Room;
  net?: Net;
  /** The app itself has fallen, and nobody has looked at it yet. */
  fall?: Fall;
  /** Told right after every snapshot, if there is one. */
  update?: Update;
  /** Grows when a device has come or gone. The list itself is asked for by whoever shows it. */
  devicesAsOf: number;
  /** Grows when a skill has changed. The library is asked for by whoever shows it. */
  libraryAsOf: number;
  /** By project, grows when its folders bring something else or somebody has answered. Whoever shows it asks again. */
  trustAsOf: Record<string, number>;
  /** By project: only those that somebody has asked for, or that were written meanwhile. */
  digests: Record<string, Digest>;
  /** The same by chat. */
  briefs: Record<string, Brief>;
  /** Grows when the connection was missing for a while: the state that comes first says nothing about the overviews. */
  digestsAsOf: number;
  /** What each member is writing or doing right now, by member. */
  live: Record<string, Live>;
  /** Only chats that have been opened. */
  history: Record<string, History>;
  /** Kept next to the events, so that a message and its stored copy change places in one step. */
  outbox: Outgoing[];
  /** The last stored event the stream has brought. The next connection asks for what comes after it. */
  cursor: number | null;
  /** `live` already takes into account every event up to this one. */
  liveAsOf: number;
}

export const emptyData: Data = {
  ready: false,
  accounts: [],
  projects: [],
  sources: [],
  bounds: { everywhere: {}, projects: {}, chats: {} },
  chats: [],
  roles: [],
  repeats: [],
  begun: [],
  logins: [],
  settings: {},
  wanted: {},
  voice: { ready: false, size: 0 },
  terminal: [],
  left: [],
  macs: [],
  devicesAsOf: 0,
  libraryAsOf: 0,
  trustAsOf: {},
  digests: {},
  briefs: {},
  digestsAsOf: 0,
  live: {},
  history: {},
  outbox: [],
  cursor: null,
  liveAsOf: 0,
};

export interface Applied {
  data: Data;
  /** A piece of an answer is missing: only a new snapshot can bring it back. */
  gap: boolean;
}

/** No text of this member has been seen yet, so any block may be the next one. */
const NO_BLOCK = -1;

export function applyPush(data: Data, push: Push): Applied {
  switch (push.type) {
    case "snapshot":
      return whole(applySnapshot(data, push));
    case "event":
      return whole(applyEvent(data, push.event));
    case "live":
      return applyLive(data, push);
    case "live_tool":
      return whole(applyLiveTool(data, push));
    case "chat":
      return whole(withChat(data, push.chat));
    case "chat_gone":
      return whole(withoutChat(data, push.id));
    case "begun":
      return whole({ ...data, begun: [...data.begun.filter(({ id }) => id !== push.begun.id), push.begun] });
    case "begun_gone":
      return whole({ ...data, begun: data.begun.filter(({ id }) => id !== push.id) });
    case "mac":
      return whole(withMac(data, push.mac));
    case "mac_gone":
      return whole(withoutMac(data, push.id));
    case "there":
      return applyFromThere(data, push);
    case "roles":
      return whole({ ...data, roles: push.roles });
    case "repeats":
      return whole({ ...data, repeats: push.repeats });
    case "account":
      return whole({ ...data, accounts: upsert(data.accounts, push.account) });
    case "account_gone":
      return whole({ ...data, accounts: data.accounts.filter((account) => account.id !== push.id) });
    case "projects":
      return whole({ ...data, projects: push.projects });
    case "sources":
      return whole({ ...data, sources: push.sources });
    case "bounds":
      return whole({ ...data, bounds: push.bounds });
    case "trust":
      return whole({ ...data, trustAsOf: { ...data.trustAsOf, [push.projectId]: (data.trustAsOf[push.projectId] ?? 0) + 1 } });
    case "login":
      return whole({ ...data, logins: withLogin(data.logins, push.login) });
    case "login_gone":
      return whole({ ...data, logins: data.logins.filter(({ id }) => id !== push.id) });
    case "settings":
      return whole({ ...data, settings: push.settings, language: push.language });
    case "voice":
      return whole({ ...data, voice: push.voice });
    case "update":
      return whole({ ...data, update: push.update });
    case "digest":
      return whole({ ...data, digests: { ...data.digests, [push.projectId]: push.digest } });
    case "brief":
      return whole({ ...data, briefs: { ...data.briefs, [push.chatId]: push.brief } });
    case "terminal":
      return whole({ ...data, terminal: push.sessions });
    case "copies":
      return whole({ ...data, copies: push.copies });
    case "bringing":
      return whole({ ...data, bringing: push.bringing });
    case "left":
      return whole({ ...data, left: push.left });
    case "room":
      return whole({ ...data, room: push.room ?? undefined });
    case "net":
      return whole({ ...data, net: push.net });
    case "fall":
      return whole({ ...data, fall: push.fall ?? undefined });
    case "library":
      return whole({ ...data, libraryAsOf: data.libraryAsOf + 1 });
    case "devices":
      return whole({ ...data, devicesAsOf: data.devicesAsOf + 1 });
    default:
      // A newer core may send what this page does not know yet.
      return whole(data);
  }
}

function whole(data: Data): Applied {
  return { data, gap: false };
}

function applySnapshot(data: Data, push: Extract<Push, { type: "snapshot" }>): Data {
  // The count on the Mac went back: its storage was replaced, and nothing held here belongs to it. Or so much has come
  // meanwhile that the open chat is read anew.
  const replaced = data.cursor !== null && (push.lastSeq < data.cursor || push.anew === true);
  return {
    ...data,
    // The Mac may have come back as that newer version.
    update: undefined,
    // Missing in the state when there is none.
    bringing: undefined,
    // Said only while there is little.
    room: undefined,
    net: undefined,
    fall: undefined,
    ...push.state,
    // Of the other Macs the service tells right after this.
    chats: [...push.state.chats, ...data.chats.filter(({ id }) => isElsewhere(id))],
    ready: true,
    live: Object.fromEntries([...push.live, ...Object.values(data.live).filter(({ chatId }) => isElsewhere(chatId))].map((live) => [live.memberId, live])),
    history: replaced ? only(data.history, isElsewhere) : data.history,
    outbox: push.state.chats.reduce(notInLine, data.outbox),
    // On a reconnect the events between the cursor and `lastSeq` are still on their way.
    // Moving the cursor here would lose them if the connection broke again before they came.
    cursor: data.cursor === null || replaced ? push.lastSeq : data.cursor,
    // Whoever has come or gone while the connection was missing has come unheard.
    devicesAsOf: data.ready ? data.devicesAsOf + 1 : data.devicesAsOf,
    libraryAsOf: data.ready ? data.libraryAsOf + 1 : data.libraryAsOf,
    digests: replaced ? {} : data.digests,
    briefs: replaced ? {} : data.briefs,
    digestsAsOf: data.ready ? data.digestsAsOf + 1 : data.digestsAsOf,
    liveAsOf: push.lastSeq,
  };
}

function only<T>(all: Record<string, T>, wanted: (key: string) => boolean): Record<string, T> {
  return Object.fromEntries(Object.entries(all).filter(([key]) => wanted(key)));
}

/** All that is held of another Mac, but not what the person has written and not sent. */
function withoutMac(data: Data, macId: string): Data {
  const isOurs = (id: string) => macOf(id) !== macId;
  return {
    ...data,
    macs: data.macs.filter(({ id }) => id !== macId),
    chats: data.chats.filter(({ id }) => isOurs(id)),
    live: only(data.live, isOurs),
    history: only(data.history, isOurs),
    outbox: data.outbox.filter(({ chatId }) => isOurs(chatId)),
  };
}

function withMac(data: Data, { chats, live, ...mac }: Extract<Push, { type: "mac" }>["mac"]): Data {
  const before = data.macs.find(({ id }) => id === mac.id);
  const isOurs = (id: string) => macOf(id) !== mac.id;
  const place = before ? data.macs.map((other) => (other === before ? mac : other)) : [...data.macs, mac];
  return {
    ...data,
    macs: place,
    chats: [...data.chats.filter(({ id }) => isOurs(id)), ...chats],
    live: { ...only(data.live, isOurs), ...Object.fromEntries(live.map((one) => [one.memberId, one])) },
    // It counts its events by itself. When it has begun anew, what was read of its chats is asked for once more.
    history: before && before.rev !== mac.rev ? only(data.history, isOurs) : data.history,
    outbox: chats.reduce(notInLine, data.outbox),
  };
}

function applyFromThere(data: Data, { mac, push }: Extract<Push, { type: "there" }>): Applied {
  const change = (what: Partial<OtherMac>) =>
    whole({ ...data, macs: data.macs.map((other) => (other.id === mac ? { ...other, ...what } : other)) });
  switch (push.type) {
    case "projects":
      return change({ projects: push.projects });
    case "roles":
      return change({ roles: push.roles });
    case "event": {
      // It has numbers of its own, and ours say nothing about them.
      const { cursor, liveAsOf } = data;
      const applied = applyEvent({ ...data, cursor: null, liveAsOf: 0 }, push.event);
      return whole({ ...applied, cursor, liveAsOf });
    }
    default:
      return applyPush(data, push);
  }
}

function applyEvent(data: Data, event: ChatEvent): Data {
  const held = data.history[event.chatId];
  const isNew = event.seq > Math.max(data.cursor ?? 0, data.liveAsOf);
  const isLate = isOutdated(data, event.chatId);
  return {
    ...data,
    history: held ? withEvent(data.history, held, event, isLate) : data.history,
    // One that is not shown yet is still shown as the one that is on its way.
    outbox: event.body.kind === "user" && !isLate ? undelivered(data.outbox, [event]) : data.outbox,
    // A replayed answer was finished before the snapshot: the text being written now is already the next one.
    live: isNew ? withoutFinished(data.live, event) : data.live,
    cursor: Math.max(data.cursor ?? 0, event.seq),
  };
}

function withEvent(history: Data["history"], held: History, event: ChatEvent, isLate: boolean): Data["history"] {
  const { chatId } = event;
  if (isLate && held.left) {
    // It has to be read anew, and nobody does that before somebody opens it.
    const { [chatId]: _outdated, ...others } = history;
    return others;
  }
  if (isLate) return { ...history, [chatId]: { ...held, late: [...(held.late ?? []), event] } };
  const events = mergeEvents(held.events, [event]);
  if (!held.left || !held.loaded || events.length <= MOST_HELD) return { ...history, [chatId]: { ...held, events } };
  return { ...history, [chatId]: { ...held, events: events.slice(-KEPT), more: true } };
}

function withoutFinished(live: Data["live"], { memberId, body }: ChatEvent): Data["live"] {
  const current = memberId === undefined ? undefined : live[memberId];
  if (!current) return live;
  switch (body.kind) {
    case "answer":
      return { ...live, [current.memberId]: { ...current, block: current.block + 1, text: "" } };
    case "tool":
      if (current.tool?.id !== body.id) return live;
      return { ...live, [current.memberId]: { ...current, tool: undefined } };
    case "turn": {
      const { [current.memberId]: _finished, ...others } = live;
      return others;
    }
    default:
      return live;
  }
}

function applyLive(data: Data, push: Extract<Push, { type: "live" }>): Applied {
  const current = data.live[push.memberId];
  // A late piece of a block that is already finished.
  if (current && push.block < current.block) return whole(data);

  const sameBlock = current?.block === push.block;
  const have = sameBlock ? current.text : "";
  if (push.at > have.length) return { data, gap: true };

  const text = have + push.text.slice(have.length - push.at);
  if (sameBlock && text === have) return whole(data);
  const next: Live = { ...current, chatId: push.chatId, memberId: push.memberId, block: push.block, text };
  return whole({ ...data, live: { ...data.live, [push.memberId]: next } });
}

function applyLiveTool(data: Data, push: Extract<Push, { type: "live_tool" }>): Data {
  const current = data.live[push.memberId];
  if (!current && !push.tool) return data;
  const next: Live = {
    ...(current ?? { chatId: push.chatId, memberId: push.memberId, block: NO_BLOCK, text: "" }),
    tool: push.tool ?? undefined,
  };
  return { ...data, live: { ...data.live, [push.memberId]: next } };
}

/** Both lists are in order. The result has every event once, also in order. */
export function mergeEvents(held: ChatEvent[], incoming: ChatEvent[]): ChatEvent[] {
  if (incoming.length === 0) return held;
  if (held.length === 0) return incoming;
  if (incoming[0]!.seq > held.at(-1)!.seq) return [...held, ...incoming];
  if (incoming.at(-1)!.seq < held[0]!.seq) return [...incoming, ...held];

  const known = new Set(held.map((event) => event.seq));
  const fresh = incoming.filter((event) => !known.has(event.seq));
  if (fresh.length === 0) return held;
  return [...held, ...fresh].sort((a, b) => a.seq - b.seq);
}

/**
 * News about one thing come by two ways, as the answer to a request and through the stream, and the answer may be read
 * last though it is the older one. Only something newer than what is held takes its place.
 */
export function upsert<T extends { id: string; rev: number }>(list: T[], item: T): T[] {
  const index = list.findIndex((other) => other.id === item.id);
  if (index === -1) return [...list, item];
  return list[index]!.rev >= item.rev ? list : list.with(index, item);
}

/** A message that has come into its line stands there and is on its way no longer: in one step, or it would be seen twice. */
export const withChat = (data: Data, chat: Chat): Data => ({
  ...data,
  chats: upsert(data.chats, chat),
  outbox: notInLine(data.outbox, chat),
});

/** An account has one sign-in at a time: a new try replaces the old one. */
export function withLogin(logins: Login[], login: Login): Login[] {
  const held = logins.find(({ accountId }) => accountId === login.accountId);
  if (held && held.rev >= login.rev) return logins;
  return [...logins.filter((other) => other !== held), login];
}

/** Erased for good, with everything that was held of it. */
export function withoutChat(data: Data, chatId: string): Data {
  const { [chatId]: _erased, ...history } = data.history;
  return {
    ...data,
    history,
    chats: data.chats.filter(({ id }) => id !== chatId),
    // They are gone with it, and the Mac says nothing more about them.
    repeats: data.repeats.filter((repeat) => repeat.chatId !== chatId),
    outbox: data.outbox.filter((message) => message.chatId !== chatId),
  };
}
