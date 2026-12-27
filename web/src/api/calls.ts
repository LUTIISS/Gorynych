import { request } from "@/api/request";
import { projectIn } from "@/papers/whose";
import type {
  Account,
  AppFacts,
  AppSetup,
  Attachment,
  Away,
  Begun,
  Bounds,
  Brief,
  Bringing,
  BringWish,
  Brought,
  Changes,
  Chat,
  Check,
  Chronicle,
  Containers,
  ContextFolder,
  Copies,
  Device,
  Diary,
  Digest,
  Disk,
  Entrance,
  Extent,
  Face,
  FaceQuestion,
  Fall,
  FilesBefore,
  FilesReturned,
  FilesWish,
  Finds,
  FolderList,
  Folders,
  GithubDays,
  History,
  HistoryChanges,
  Found,
  HadMind,
  Health,
  Hello,
  InsideCopy,
  KeyQuestion,
  LetIn,
  Library,
  Login,
  Member,
  Mended,
  Mending,
  Mishap,
  Mode,
  Move,
  Moves,
  Near,
  NewKey,
  NewMember,
  NewsHere,
  Note,
  OldVersion,
  OpenedSkill,
  OtherMac,
  Outside,
  Paper,
  PaperInside,
  PaperOfChat,
  PaperTable,
  PaperText,
  Passage,
  Pauses,
  PhoneNews,
  Profile,
  ProfileInside,
  ProfilePart,
  Project,
  Provider,
  Repeat,
  Reply,
  Role,
  Sent,
  Servers,
  Sessions,
  Settings,
  Sight,
  Sketch,
  Skill,
  SkillPage,
  SlateWish,
  Sorting,
  Spent,
  TakenProfile,
  Tasks,
  TaskText,
  TeamBoard,
  Ticket,
  Traces,
  Tree,
  Trial,
  Trusted,
  Stops,
  Tunnel,
  Version,
  View,
  Voice,
  WhyNot,
  Worktrees,
} from "@/api/types";
import { onThisMac } from "@/lib/link";
import type { Trouble } from "@/state/trouble";
import type { Piece, Taken } from "@/voice/sender";
import { smaller } from "@/voice/small";

/** Ids may contain a slash, as in "claude/own". */
const id = encodeURIComponent;

export const hello = (timeout?: number, signal?: AbortSignal) => request<Hello>("GET", "/api/hello", { timeout, signal });

export const pair = (code: string, name: string) => request("POST", "/api/pair", { body: { code, name } });

/** Right after the link. The key has to be made within ten minutes. */
export const askForKey = () => request<KeyQuestion>("POST", "/api/face/new");

export const handKey = (key: NewKey) => request("POST", "/api/face/new/done", { body: key });

export const askForFace = () => request<FaceQuestion>("POST", "/api/face");

/** Brings a new cookie. The old one is dead from that moment on, and so are the streams that were opened with it. */
export const handFace = (face: Face) => request("POST", "/api/face/done", { body: face });

export const readHealth = () => request<Health>("GET", "/api/health");
export const readDisk = () => request<Disk>("GET", "/api/health/disk");
export const readTroubles = () => request<Mishap[]>("GET", "/api/health/troubles");
/** `fall`: with what is known of that one before everything else, and `whole` with the command at which it was. */
export const readReport = (fall?: string, whole = false) =>
  request<{ report: string }>("GET", `/api/health/report${fall ? `?fall=${id(fall)}&whole=${whole}` : ""}`);

/** The lightest model of the person reads the same report. */
export const explainReport = () => request<{ explained: string }>("POST", "/api/health/explain", { timeout: LONG });

export const readFalls = () => request<{ falls: Fall[] }>("GET", "/api/falls");
export const haveSeenFalls = () => request("POST", "/api/falls/seen");
/** The lightest model reads what is known and says it in plain words. */
export const explainFall = (at: string) => request<{ explained: string }>("POST", "/api/falls/explain", { body: { at }, timeout: LONG });

/** `memory`: the programs that only wait. `disk`: what comes back by itself. */
export const free = (what: "memory" | "disk") => request("POST", "/api/health/free", { body: { what } });

export const readOutside = () => request<Outside>("GET", "/api/outside");

export const tellMisses = (diary: Diary) => request<object>("POST", "/api/outside/misses", { body: diary });
export const readPauses = () => request<Pauses>("GET", "/api/outside/pauses");

export const openOutside = (on: boolean) => request<Outside>("POST", "/api/outside", { body: { on } });

/** Goes through both doors as a phone would, and takes as long as the slowest: 12 seconds at most. */
export const tryOutside = () => request<Trial>("POST", "/api/outside/try", { body: {} });

/** Gives the address back. The next one will be another. */
export const forgetOutside = () => request<Outside>("DELETE", "/api/outside");

export const readNear = () => request<Near>("GET", "/api/near");
export const openNear = (on: boolean) => request<Near>("POST", "/api/near", { body: { on } });
/** The network in which the Mac is right now is a home as well. */
export const nearHere = () => request<Near>("POST", "/api/near/here", { body: {} });
/** What a device has to believe goes to one nearby. macOS shows its own window for that, over ours. */
export const airDropNear = () => request("POST", "/api/near/airdrop", { body: {} });
/** Also throws away what devices believe. Each of them has to learn it anew. */
export const forgetNear = () => request<Near>("DELETE", "/api/near");

export const readNewsHere = () => request<NewsHere>("GET", "/api/push");

export const sendNewsHere = (to: PushSubscriptionJSON) => request("POST", "/api/push", { body: to });

export const stopNewsHere = () => request("DELETE", "/api/push");

/** One to look at. Without a device it goes to this very one, after five seconds. It is there when the service has answered the Mac. */
export const tryNews = (device?: string) => request<Sent>("POST", "/api/push/try", { body: { device }, timeout: 60_000 });

export const readNewsOfPhones = () => request<PhoneNews[]>("GET", "/api/push/phones");

/** `from`: an event, and which part of the chat is wanted. Without it that is the end. */
export const readEvents = (chatId: string, limit: number, from?: readonly [part: "before" | "around" | "after", seq: number]) =>
  request<Passage>("GET", `/api/chats/${id(chatId)}/events?limit=${limit}${from ? `&${from.join("=")}` : ""}`);

export interface NewChat {
  key: string;
  projectId: string;
  members: NewMember[];
  text?: string;
  /** Ids of what `sendFile` has brought to the Mac. */
  files?: string[];
  /** A working copy, instead of the folder of the project. */
  folder?: string;
  /** How far those in it go by themselves, from the first message on. */
  bounds?: Bounds;
  /** What it was in the form until now. */
  begun?: string;
}
export const createChat = (chat: NewChat) => request<Chat>("POST", "/api/chats", { body: chat });

export interface ChatChange {
  title?: string;
  archived?: boolean;
  deleted?: boolean;
  /** `null` ends it. */
  check?: Check | null;
  stage?: string | null;
}
export const changeChat = (chatId: string, change: ChatChange) =>
  request<Chat>("PATCH", `/api/chats/${id(chatId)}`, { body: change });

/** Somebody does something on this page. The answer says when nobody was here, if the person has just come back from hours. */
export const here = () => request<Partial<Away>>("POST", "/api/here", { body: {} });

/** The person has seen everything up to this event. Of a chat on another Mac everything there is, when none is named. */
export const look = (chatId: string, seq: number | undefined) =>
  request("POST", `/api/chats/${id(chatId)}/look`, { body: { seq } });

/** For good. Only what lies in the trash can be erased. */
export const eraseChat = (chatId: string) => request("DELETE", `/api/chats/${id(chatId)}`);

export const emptyTrash = () => request("DELETE", "/api/trash");

/** `chatId`: only there, and everything that was said with these words. */
export const search = (words: string, signal: AbortSignal, chatId?: string) =>
  request<Found>("GET", `/api/search?q=${id(words)}${chatId === undefined ? "" : `&chat=${id(chatId)}`}`, { signal });

interface NewMessage {
  key: string;
  text: string;
  files?: string[];
  to: string[];
  /** A quick reply, as it stood there. */
  offered?: boolean;
  /** The message whose place it takes. */
  instead?: number;
  /** The version of the chat it is said in, when another one counts. */
  way?: string;
  /** Not into the line, but into the running work. */
  now?: boolean;
  /** What it was in the field until now. It is over in the same moment. */
  begun?: string;
  /** Files that go back before anybody hears it. Refused with `changed` when somebody else has been there since the list was read. */
  returns?: FilesWish;
}

/** It is said, or it stands in the line of the chat, under the key it was sent with. */
export type Said = { seq: number; waits?: undefined } | { waits: string; chat: Chat };

export const say = (chatId: string, message: NewMessage, signal?: AbortSignal) =>
  request<Said>("POST", `/api/chats/${id(chatId)}/messages`, { body: message, signal });

export interface NewBegun extends Pick<Begun, "chatId" | "words" | "choice" | "version"> {
  files: string[];
  /** The version that this page is about to replace. */
  seen?: Version;
}

export const keepBegun = (name: string, begun: NewBegun, farewell?: boolean) =>
  request<Begun>("PUT", `/api/begun/${id(name)}`, { body: begun, farewell });

export const endBegun = (name: string, farewell?: boolean) => request("DELETE", `/api/begun/${id(name)}`, { farewell });

export interface LineChange {
  text?: string;
  /** Whom it is for from now on. */
  to?: string[];
  /** It stands before this one from now on, and at the end when that is empty. */
  before?: string;
  /** The person is writing. Said again every half a minute for as long as that is so. */
  editing?: boolean;
  /** Takes back that it was taken away. */
  back?: true;
}
export const changeWaiting = (waitingId: string, change: LineChange) =>
  request<Chat>("PATCH", `/api/line/${id(waitingId)}`, { body: change });

/** It is not said. For a day it can be brought back. */
export const dropWaiting = (waitingId: string) => request<Chat>("DELETE", `/api/line/${id(waitingId)}`);

/** Into the running work, without stopping anybody. Whoever is free begins with it. */
export const sayNow = (waitingId: string) => request<Chat>("POST", `/api/line/${id(waitingId)}/now`);

/** The work is stopped, and this one is what follows. */
export const beginWith = (waitingId: string) => request<Chat>("POST", `/api/line/${id(waitingId)}/first`);

/** After a stop or a mistake. With `then` as soon as the limit is back, and once more takes that back. */
export const goOnWithLine = (chatId: string, then?: true) =>
  request<Chat>("POST", `/api/chats/${id(chatId)}/line`, { body: { then } });

/** The chat as it is in another version. Nothing is changed by looking. */
export const lookAtWay = (chatId: string, way: string) =>
  request<View>("GET", `/api/chats/${id(chatId)}/ways/${id(way)}`);

/** From now on this version is the one that counts. */
export const takeWay = (chatId: string, way: string) => request("POST", `/api/chats/${id(chatId)}/ways/${id(way)}`);

/** A new chat that begins with a part of this one. */
export const branchOff = (
  chatId: string,
  from: { key: string; seq: number; answers?: boolean; only?: string; way?: string },
) => request<Chat>("POST", `/api/chats/${id(chatId)}/branch`, { body: from });

/** This member answers a message once more, or for the first time when it was not asked. */
export const answerMessage = (memberId: string, message: { key: string; seq: number; way?: string }) =>
  request("POST", `/api/members/${id(memberId)}/answer`, { body: message });

/** What the person often says at this point of a chat, up to three, the best first. */
export const readReplies = (chatId: string) => request<Reply[]>("GET", `/api/chats/${id(chatId)}/replies`);

/** And with what they often begin in a project. */
export const readFirstReplies = (projectId: string) => request<Reply[]>("GET", about(projectId, "replies"));

/** What was done together. The first time after a start it takes a moment: everything is read. */
export const readChronicle = () => request<Chronicle>("GET", "/api/chronicle");

export const readLearned = () => request<Reply[]>("GET", "/api/replies");

/** `back` takes the last of the other two back. */
export type Learning = { do: "never"; words: string } | { do: "forget" } | { do: "back" };

/** Gives what is left. */
export const changeLearned = (change: Learning) => request<Reply[]>("PATCH", "/api/replies", { body: change });

export const addMember = (chatId: string, member: NewMember) =>
  request<Member>("POST", `/api/chats/${id(chatId)}/members`, { body: member });

/** An empty role ends the part, and an empty model or effort takes the choice back. */
export const changeMember = (memberId: string, change: { model?: string; effort?: string; mode?: Mode; role?: string }) =>
  request<Member>("PATCH", `/api/members/${id(memberId)}`, { body: change });

/** Who does something else than usual. The Mac may look into conversations that nobody has opened for long. */
export const readOtherMinds = (provider: Provider) => request<HadMind[]>("GET", `/api/minds/others?provider=${provider}`);

/** Everybody of this program does as usual from now on. Gives what they had. */
export const mindsEverywhere = (provider: Provider) => request<HadMind[]>("POST", "/api/minds/everywhere", { body: { provider } });

export const mindsBack = (had: HadMind[]) => request("POST", "/api/minds/back", { body: had });

export const addRole = (role: Omit<Role, "id">) => request<Role>("POST", "/api/roles", { body: role });

/** The lightest model writes a part out of a sentence, or changes the one that stands in the form (`now`). Nothing is kept. */
export const sketchRole = (wish: string, now?: Sketch) =>
  request<Sketch>("POST", "/api/roles/sketch", { body: { wish, now }, timeout: LONG });
/** Three that would be of use for what the person has been doing. It reads the titles of their chats. */
export const thinkOfRoles = () => request<Sketch[]>("POST", "/api/roles/ideas", { timeout: LONG });

/** Also brings back one that has been thrown away, under the same id. */
export const keepRole = ({ id: roleId, ...role }: Role) => request<Role>("PUT", `/api/roles/${id(roleId)}`, { body: role });

/** Whoever plays it plays no part any more. */
export const dropRole = (roleId: string) => request("DELETE", `/api/roles/${id(roleId)}`);

/** The link of a new device, which was made on that Mac. */
export const addMac = (link: string) => request<OtherMac>("POST", "/api/macs", { body: { link }, timeout: 45_000 });
export const renameMac = (macId: string, name: string) => request<OtherMac>("PATCH", `/api/macs/${id(macId)}`, { body: { name } });
export const forgetMac = (macId: string) => request<unknown>("DELETE", `/api/macs/${id(macId)}`);

/** The first time it takes up to 8 seconds: a program is asked what it can. */
export const readSkills = (projectId: string) => request<Skill[]>("GET", `/api/projects/${id(projectId)}/skills`);

type NewRepeat = Omit<Repeat, "id" | "next">;
export const addRepeat = (repeat: NewRepeat) => request<Repeat>("POST", "/api/repeats", { body: repeat });

export const changeRepeat = (repeatId: string, repeat: NewRepeat) =>
  request<Repeat>("PUT", `/api/repeats/${id(repeatId)}`, { body: repeat });

export const dropRepeat = (repeatId: string) => request("DELETE", `/api/repeats/${id(repeatId)}`);

/** Says it at once. When the clock says it next stays as it was. */
export const repeatNow = (repeatId: string, key: string) =>
  request<Said>("POST", `/api/repeats/${id(repeatId)}/now`, { body: { key } });

// A project from above

const about = (projectId: string, what: string) => `/api/projects/${id(projectId)}/${what}`;

/** Several programs may be asked on the Mac before the answer comes. */
const LONG = 90_000;
const MINUTE = 60_000;

export const readDigest = (projectId: string) => request<Digest>("GET", about(projectId, "digest"));

/** Begins to write a new one. With `ifOld` only when something has happened since and the last one is not fresh. */
export const makeDigest = (projectId: string, ifOld = false) =>
  request<Digest>("POST", about(projectId, "digest"), { body: { ifOld } });

/** Of a project the first two, of a chat the others. */
export type ListName = "next" | "remember" | "check" | "decide" | "left" | "done" | "decided";
/** What the person does to an overview. `about` is only there in the one of a chat, and without words the model says it again. */
export type SheetChange =
  | { do: "add"; list: ListName; text: string }
  | { do: "change"; id: string; text?: string; done?: boolean }
  | { do: "drop"; id: string }
  | { do: "about"; text: string };
export const changeDigest = (projectId: string, change: SheetChange) =>
  request<Digest>("PATCH", about(projectId, "digest"), { body: change });

export const readBrief = (chatId: string) => request<Brief>("GET", `/api/chats/${id(chatId)}/brief`);

/**
 * Begins to write about these chats, and the news come as pushes. With `ifOld` the Mac picks those where something has ended
 * since the last time, and only when the person has agreed to it (the setting `briefs`).
 */
export const writeBriefs = (chats: string[], ifOld = false) =>
  request("POST", "/api/briefs", { body: { chats, ifOld } });

export const changeBrief = (chatId: string, change: SheetChange) =>
  request<Brief>("PATCH", `/api/chats/${id(chatId)}/brief`, { body: change });

/** git is asked for it. */
export const readTraces = (chatId: string) =>
  request<Traces>("GET", `/api/chats/${id(chatId)}/traces`, { timeout: LONG });

/** Which chats stand in a folder full of different things, and are really about one of them. */
export const readSorting = () => request<Sorting[]>("GET", "/api/sorting", { timeout: LONG });

/** Chats go on in other projects, with everything that was said. One that cannot go holds up no other. */
export const moveChats = (moves: readonly Move[]) => request<Moves>("POST", "/api/chats/move", { body: { moves }, timeout: LONG });

const below = (at: string | undefined, more: Record<string, string> = {}) =>
  new URLSearchParams({ ...(at !== undefined && { at }), ...more }).toString();

/** What lies in the folders of a project that are open, all in one question. `at`: a working copy. */
export const readOpenFolders = (projectId: string, asked: { at?: string; open: readonly string[]; known?: string }, signal?: AbortSignal) =>
  request<Folders>("POST", about(projectId, "files"), { body: asked, signal });

/** What nobody has committed. */
export const readChangedFiles = (projectId: string, at: string | undefined, signal?: AbortSignal) =>
  request<Finds>("GET", about(projectId, `files/changed?${below(at)}`), { signal });

/** Files by their names. */
export const findFiles = (projectId: string, at: string | undefined, words: string, signal?: AbortSignal) =>
  request<Finds>("GET", about(projectId, `files/find?${below(at, { q: words })}`), { signal });

/** None without git. */
export const readTrees = (projectId: string) => request<Tree[]>("GET", about(projectId, "trees"), { timeout: LONG });

/** A hundred thousand files come and go for minutes, and the Mac gives them as long (`FOR_A_COPY` in trees.rs). */
const FOR_A_COPY = 20 * MINUTE;

/** On a new branch, or on an old one as it is. */
export const addTree = (projectId: string, branch: string) =>
  request<Tree>("POST", about(projectId, "trees"), { body: { branch }, timeout: FOR_A_COPY });

/** `lose`: files that git leaves out and that the person has seen by name. */
export const removeTree = (projectId: string, path: string, lose: readonly string[] = []) =>
  request("DELETE", `${about(projectId, "trees")}?path=${id(path)}`, { body: { lose }, timeout: FOR_A_COPY });

/** With what would go with each of them, and the branches beside them. */
export const readWorktrees = (projectId: string) => request<Worktrees>("GET", about(projectId, "worktrees"), { timeout: LONG });

/** The Mac keeps them for three minutes. `anew` asks GitHub again. */
export const readTasks = (projectId: string, anew: boolean) =>
  request<Tasks>("GET", `${about(projectId, "tasks")}${anew ? "?anew=true" : ""}`, { timeout: LONG });

/** Everything that is on the person, wherever it lies. The Mac keeps it for a minute. */
/** By its address on the web. */
export const readTaskText = (url: string, anew: boolean) =>
  request<TaskText>("GET", `/api/tasks/text?url=${id(url)}${anew ? "&anew=true" : ""}`, { timeout: LONG });

/** Puts the person on a task, or takes them off it. The whole team sees it. */
export const takeTask = (url: string, mine: boolean) => request("PUT", "/api/tasks/mine", { body: { url, mine }, timeout: LONG });

/** Where a picture in the text of a task comes from: only `gh` is signed in there. */
export const taskPicture = (url: string) => `/api/tasks/picture?url=${id(url)}`;

/** Without a view it is the first one of the team. */
export const readTeamBoard = (board: string, view: string, all: boolean, anew: boolean) =>
  request<TeamBoard>("GET", `/api/boards/${id(board)}?all=${all}${view ? `&view=${id(view)}` : ""}${anew ? "&anew=true" : ""}`, {
    timeout: LONG,
  });

/** Into another column, or into none. The whole team sees it. */
export const moveTeamCard = (board: string, view: string, card: string, column: string | null) =>
  request("PATCH", `/api/boards/${id(board)}/cards/${id(card)}`, { body: { column, view: view || undefined }, timeout: LONG });

/** The newest `most` of them. `everybody`: with the branches that are only on a server. */
export const readHistory = (projectId: string, most: number, everybody: boolean) =>
  request<History>("GET", `${about(projectId, "history")}?most=${most}&everybody=${everybody}`, { timeout: LONG });
export const readHistoryStep = (projectId: string, hash: string) => request<HistoryChanges>("GET", `${about(projectId, "history")}/${id(hash)}`, { timeout: LONG });
/** What it has changed in one file, as git writes it. */
export const readHistoryChange = (projectId: string, hash: string, path: string) =>
  request<{ change: string }>("GET", `${about(projectId, "history")}/${id(hash)}/change?path=${id(path)}`, { timeout: LONG });

export const readDays = (anew = false) => request<GithubDays>("GET", `/api/github/days${anew ? "?anew=true" : ""}`, { timeout: LONG });

export const readMyTasks = (anew: boolean) => request<Tasks>("GET", `/api/tasks${anew ? "?anew=true" : ""}`, { timeout: LONG });

export const readNotes = (projectId: string, words = "", signal?: AbortSignal) =>
  request<Note[]>("GET", `${about(projectId, "notes")}${words ? `?q=${id(words)}` : ""}`, { timeout: LONG, signal });

/** In the program that such files belong to. Only from a window of the app. */
export const openNote = (projectId: string, path: string) =>
  request("POST", about(projectId, "notes/open"), { body: { path } });

/** All folders with context, not only the new ones. */
export const setSources = (projectId: string, paths: string[]) =>
  request("PUT", about(projectId, "sources"), { body: { paths } });

/** Those of the folders for all projects that this one does not want. */
export const setUnwanted = (projectId: string, unwanted: string[]) =>
  request("PUT", about(projectId, "sources"), { body: { unwanted } });

/** The folders that all projects know. */
export const setSharedSources = (paths: string[]) => request("PUT", "/api/sources", { body: { paths } });

/** `of`: the project or the chat they are set for, "projects/ID" or "chats/ID". Without it they hold everywhere. */
export const saveBounds = (bounds: Bounds, of?: string) =>
  request("PUT", of === undefined ? "/api/bounds" : `/api/${of.split("/").map(id).join("/")}/bounds`, { body: bounds });

/** What the folder of a chat brings for the programs that answer there. A drive that sleeps takes its time. */
export const readBrought = (chatId: string) => request<Brought>("GET", `/api/chats/${id(chatId)}/trust`, { timeout: LONG });

/** Says how it is now. With another `version` nothing was kept: it is something else by now, and has to be looked at again. */
export const answerBrought = (chatId: string, version: string, allow: boolean) =>
  request<Brought>("POST", `/api/chats/${id(chatId)}/trust`, { body: { version, allow }, timeout: LONG });

export const readTrusted = () => request<Trusted[]>("GET", "/api/trust", { timeout: LONG });

/** The same for the folder of a project, and there a no takes back everything. `null`: nothing is left to be said about it. */
export const answerForProject = (projectId: string, version: string, allow: boolean) =>
  request<Trusted | null>("POST", about(projectId, "trust"), { body: { version, allow }, timeout: LONG });

/** How the folders of a project are, or all there are. A drive that sleeps takes its time. */
export const readContext = (projectId?: string) =>
  request<ContextFolder[]>("GET", `/api/context${projectId ? `?project=${id(projectId)}` : ""}`, { timeout: LONG });

/** Where the folder is that somebody has let go over the page. A browser tells only its name and what is in it. */
export const findDropped = (name: string, inside: string[]) =>
  request<{ paths: string[] }>("POST", "/api/folders/which", { body: { name, inside }, timeout: LONG });

export const readSpent = (days: number) => request<Spent[]>("GET", `/api/limits?days=${days}`);

// Conversations from a terminal

/** Of one project or from everywhere. The first time it takes seconds: some programs have to start before they answer. */
export const readSessions = (projectId?: string) =>
  request<Sessions>("GET", `/api/sessions${projectId ? `?project=${id(projectId)}` : ""}`, { timeout: LONG });

export interface Opening {
  provider: Provider;
  accountId: string;
  id: string;
  /**
   * Who goes on with it, always in a chat of its own, one for each `key`. With nobody named it is the subscription it was
   * begun with, in this `mode`, and what is in a chat already is not opened a second time.
   */
  members?: NewMember[];
  mode?: Mode;
  key: string;
}
export const openSession = (opening: Opening) =>
  request<Chat>("POST", "/api/sessions/open", { body: opening, timeout: LONG });

/** Begins to add them, and the answer comes at once. What was stopped goes on with the same wish. */
export const bringSessions = (wish: BringWish, mode: Mode) =>
  request<Bringing>("POST", "/api/sessions/bring", { body: { ...wish, mode } });

export const stopBringing = () => request("DELETE", "/api/sessions/bring");

/** All that were added last go to the trash. `kept`: chats in which something was said since. */
export const takeBack = () => request<{ gone: number; kept: number }>("POST", "/api/sessions/bring/undo", { timeout: LONG });

export const sawBringing = () => request("POST", "/api/sessions/bring/seen");

// Copies

export const readCopies = () => request<Copies>("GET", "/api/copies", { timeout: LONG });

/** Begins, and how it goes is told by the stream. */
export const makeCopy = () => request("POST", "/api/copies");

/** The Mac has to unpack it for that. */
export const lookIntoCopy = (name: string) => request<InsideCopy>("GET", `/api/copies/${id(name)}`, { timeout: LONG });

export const returnFromCopy = (name: string) => request("POST", `/api/copies/${id(name)}/return`);

export const setCopiesFolder = (path: string | null) =>
  request<Copies>("PUT", "/api/copies/folder", { body: { path }, timeout: LONG });

/** One of them, or their folder. Only in a window of the app. */
export const revealCopies = (name?: string) => request("POST", "/api/copies/reveal", { body: { name } });

export const readProfile = () => request<Profile>("GET", "/api/profile", { timeout: LONG });
export const profileAddress = (without: readonly ProfilePart[]) =>
  `/api/profile/file${without.length > 0 ? `?without=${without.join(",")}` : ""}`;
/** Only looks: nothing changes yet. */
export const lookIntoProfile = (file: Blob) => request<ProfileInside>("POST", "/api/profile/look", { file });
export const takeProfile = (fileId: string, items: [ProfilePart, string][]) =>
  request<TakenProfile>("POST", "/api/profile/take", { body: { id: fileId, items }, timeout: LONG });
/** What the person has changed since stays: `kept`. */
export const putProfileBack = () => request<{ back: number; kept: number }>("POST", "/api/profile/back", { timeout: LONG });

/** Every chat as a file that can be read without us, in a zip. */
export const exportAddress = "/api/chats.zip";

/** How to go on in a terminal with what a member remembers. Nothing while it has not said a word. */
export const readCommand = (memberId: string) =>
  request<{ command?: string }>("GET", `/api/members/${id(memberId)}/terminal`);

// The library of skills

/** Everything there is, also what was deleted. The Mac looks at the folders for it. */
export const readLibrary = () => request<Library>("GET", "/api/library", { timeout: LONG });

const kept = (skillId: string, what = "") => `/api/library/${id(skillId)}${what}`;

/** `place`: one of its places, when they are apart. */
export const openSkill = (skillId: string, place?: string) =>
  request<OpenedSkill>("GET", kept(skillId, place === undefined ? "" : `?place=${id(place)}`));

export const readSkillFile = (skillId: string, path: string, place?: string) =>
  request<SkillPage>("GET", kept(skillId, `/file?${new URLSearchParams({ path, ...(place !== undefined && { place }) })}`));

export const readVersion = (skillId: string, version: string) =>
  request<OldVersion>("GET", kept(skillId, `/versions/${id(version)}`));

export interface NewSkill {
  name: string;
  description: string;
  /** Without it the Mac writes a beginning. */
  text?: string;
  programs: Provider[];
}
export const addSkill = (skill: NewSkill) => request<OpenedSkill>("POST", "/api/library", { body: skill });

export interface SkillChange {
  text: string;
  /** The version that was shown. When there is a newer one, nothing is written and the refusal has the code "changed". */
  was: string;
  note?: string;
  /** Only there, when the places are apart. */
  place?: string;
}
export const saveSkill = (skillId: string, change: SkillChange) =>
  request<OpenedSkill>("PUT", kept(skillId), { body: change });

/** With all files as they were. What is there now becomes a version as well. */
export const restoreSkill = (skillId: string, version: string) =>
  request<OpenedSkill>("POST", kept(skillId, "/restore"), { body: { version } });

/** All places get the files of this one. */
export const joinSkill = (skillId: string, place: string) =>
  request<OpenedSkill>("POST", kept(skillId, "/join"), { body: { place } });

export const giveSkill = (skillId: string, programs: Provider[]) =>
  request<OpenedSkill>("PUT", kept(skillId, "/programs"), { body: { programs } });

/** Out of all places. The versions stay. */
export const removeSkill = (skillId: string) => request("DELETE", kept(skillId));

/** A zip with all skills and their history. */
export const backupAddress = "/api/library/backup";

export const removeMember = (memberId: string) => request("DELETE", `/api/members/${id(memberId)}`);

/** Whether anybody can see this page. The Mac asks less while nobody does. */
export const turnPage = (page: string, seen: boolean) => request("POST", "/api/page", { body: { page, seen } });

const servers = (projectId: string, name = "") => `/api/projects/${id(projectId)}/servers${name && `/${id(name)}`}`;

export const readServers = (projectId: string) => request<Servers>("GET", servers(projectId));
/** `agreed`: the person has seen the whole command. Within a second and a half it says what it has against it. */
export const startServer = (projectId: string, kept: string, agreed: boolean) =>
  request("POST", servers(projectId, kept), { body: { agreed } });
export const restartServer = (projectId: string, serverId: string, agreed: boolean) =>
  request("POST", servers(projectId, serverId), { body: { agreed, again: true } });
export const endServer = (projectId: string, serverId: string) => request("DELETE", servers(projectId, serverId));
export const forgetServer = (projectId: string, kept: string) => request("DELETE", `${servers(projectId, kept)}?forget=true`);
export const readServerLog = (projectId: string, kept: string) => request<{ said: string }>("GET", `${servers(projectId, kept)}/log`);

/** Takes a second or two: Docker is asked. */
export const readContainers = (projectId: string) => request<Containers>("GET", `/api/projects/${id(projectId)}/containers`);
/** `again`: those that run are stopped first. */
export const turnContainers = (projectId: string, ids: string[], on: boolean, again = false) =>
  request("POST", `/api/projects/${id(projectId)}/containers`, { body: { ids, on, again }, timeout: 60_000 });

export const readContainerLog = (projectId: string, container: string) =>
  request<{ said: string }>("GET", `/api/projects/${id(projectId)}/containers/${id(container)}/log`);

/** An address at which another device sees a site of the Mac, good once and for a minute. The way there is opened first. */
export const askForSite = (project: string, port: number, way: string) =>
  request<{ url: string }>("POST", "/api/sites", { body: { project, port, way } });

/** With everything it has started. Takes up to three seconds. */
export const endLeft = (leftId: string) => request("DELETE", `/api/left/${id(leftId)}`);

export const stopMember = (memberId: string) => request("POST", `/api/members/${id(memberId)}/stop`);

/** Its last answer has broken off or was stopped, and is taken up again. */
export const takeUp = (memberId: string) => request("POST", `/api/members/${id(memberId)}/again`);

export interface AskAnswer {
  allow: boolean;
  note?: string;
  answers?: Record<string, string[]>;
  /** With a yes: nobody is asked about this tool any more. Only where the ask has `always`. */
  always?: boolean;
}
export const answerAsk = (askId: string, answer: AskAnswer) =>
  request("POST", `/api/asks/${id(askId)}`, { body: answer });

/** What was refused is allowed after all: once, or in this chat from now on. The agent hears it as a message of the person. */
export const letThrough = (refusalId: string, always: boolean) =>
  request("POST", `/api/refusals/${id(refusalId)}`, { body: { always } });

export const readFolders = (path?: string) =>
  request<FolderList>("GET", path === undefined ? "/api/folders" : `/api/folders?path=${id(path)}`);

/** By words in the name of a folder. Takes up to a second and a half. */
export const findFolders = (words: string, signal: AbortSignal) =>
  request<FolderList>("GET", `/api/folders/find?q=${id(words)}`, { signal });

/** The window of macOS. Nobody knows how long the person will look around in it. */
export const chooseFolder = () =>
  request<{ path: string | null }>("POST", "/api/folders/choose", { timeout: 60 * 60_000 });

/** `path`: one of its working copies. */
export const revealProject = (projectId: string, path?: string) =>
  request("POST", `/api/projects/${id(projectId)}/reveal${path === undefined ? "" : `?path=${id(path)}`}`);

export const addProject = (path: string) => request<Project>("POST", "/api/projects", { body: { path } });

export const removeProject = (projectId: string) => request("DELETE", `/api/projects/${id(projectId)}`);

export const addAccount = (provider: Provider, name: string) =>
  request<Account>("POST", "/api/accounts", { body: { provider, name } });

export const removeAccount = (accountId: string) => request("DELETE", `/api/accounts/${id(accountId)}`);

/** Holds every program of the agents with all that it has started, or lets them go on. */
export const switchNet = (cut: boolean) => request("POST", "/api/net", { body: { cut } });

/** The VPN that is there at this moment, if there is one. */
export const lookForVpn = () => request<{ sees?: Tunnel }>("GET", "/api/net/vpn");

/** The answer comes when macOS has the password, and `done` is false when the person has not given it. */
export const stopWithoutVpn = (stops: Stops) => request<{ done: boolean }>("PUT", "/api/net/vpn", { body: { stops }, timeout: 600_000 });

export const refreshAccount = (accountId: string) => request("POST", `/api/accounts/${id(accountId)}/refresh`);

export const startLogin = (accountId: string) => request<Login>("POST", `/api/accounts/${id(accountId)}/login`);

/** Of `gh`, the program that the tasks come through. Signed in already, it gets a right: to read boards, or to move their cards. */
export const startTaskLogin = (toMove: boolean) => request<Login>("POST", `/api/tasks/login${toMove ? "?moves=true" : ""}`);

export const sendLoginCode = (loginId: string, code: string) =>
  request<Login>("POST", `/api/logins/${id(loginId)}/code`, { body: { code } });

export const cancelLogin = (loginId: string) => request("DELETE", `/api/logins/${id(loginId)}`);

/** Changes what is named, `null` forgets it. */
export const saveSettings = (changes: Settings, farewell?: boolean) =>
  request("PATCH", "/api/settings", { body: changes, farewell });

export const readApp = () => request<AppFacts>("GET", "/api/app");

/** Closes the app and opens the newer version of it. While somebody works the app asks first, in a window of macOS. */
export const renewApp = () => request("POST", "/api/app/update");

/** Something of the page has broken, and the Mac writes it down. */
export const tellTrouble = (trouble: Trouble & { chat?: string }) => request("POST", "/api/trouble", { body: trouble });

export const setUpApp = (change: { atLogin: boolean }) => request<AppSetup>("PATCH", "/api/app", { body: change });

/** Only from the slate on the desktop. */
export const askTheApp = (wish: SlateWish) => request("POST", "/api/app/slate", { body: { wish } });

/** Opens the settings of macOS where the microphone is allowed. Only in a window of the app. */
export const openMicrophoneSettings = () => request("POST", "/api/app/microphone");

export const fetchVoiceModel = () => request<Voice>("POST", "/api/voice/model");

/** Loads the model while the person begins to speak. */
export const getReadyToHear = () => request("POST", "/api/voice/ready", { timeout: 60_000 });

/** What the Mac has to know before it writes down what somebody says. */
export interface Spoken {
  /** Two letters or `auto`. */
  language: string;
  /** Names that are likely to be said. */
  words: string;
}

/**
 * A piece of what somebody is saying. `dictation` is any name for all pieces that belong together. The last one is answered when
 * everything is written down, or after 8 seconds.
 */
export const sendSpeech = (dictation: string, { at, sound, isLast, seen }: Piece, spoken: Spoken, signal: AbortSignal) => {
  const asked = new URLSearchParams({ at: `${at}` });
  if (at === 0) for (const [name, value] of Object.entries(spoken)) asked.set(name, value);
  if (isLast) asked.set("last", "true");
  if (seen !== undefined) asked.set("seen", `${seen}`);
  // On the Mac itself nothing is won with less.
  const isSmall = !onThisMac();
  if (isSmall) asked.set("small", "true");
  const path = `/api/voice/${id(dictation)}?${asked}`;
  // Whoever goes from one network to another has a way that is silent and not broken. It is not waited for long.
  return request<Taken>("POST", path, { sound: isSmall ? smaller(sound) : sound, signal, timeout: 15_000 });
};

/** Nobody wants it any more. */
export const dropSpeech = (dictation: string) => request("DELETE", `/api/voice/${id(dictation)}`);

interface Sending {
  /** How large the picture is, when this browser could draw it. */
  extent?: Extent;
  onShare?(share: number): void;
  signal?: AbortSignal;
}

/** Ahead of the message it will stand beside. */
export const sendFile = (file: Blob, name: string, { extent, ...way }: Sending) =>
  request<Attachment>(
    "POST",
    `/api/files?name=${id(name)}${extent ? `&width=${extent.width}&height=${extent.height}` : ""}`,
    { file, ...way },
  );

/** Of a picture that is too large for the programs, or of a kind that they cannot read. */
export const sendCopy = (fileId: string, picture: Blob, { width, height }: Extent, signal?: AbortSignal) =>
  request<Attachment>("POST", `/api/files/${id(fileId)}/copy?width=${width}&height=${height}`, { file: picture, signal });

/** Only until it is sent. */
export const dropFile = (fileId: string) => request("DELETE", `/api/files/${id(fileId)}`);

/** `small`: a picture as it is shown in a chat. Otherwise the file as it came. */
export const fileAddress = (fileId: string, small = false) => `/api/files/${id(fileId)}${small ? "?small=true" : ""}`;

// Files that a chat speaks of

/** `whose`: a chat, or a project (src/papers/whose.ts). */
const papers = (whose: string, what = "") => {
  const projectId = projectIn(whose);
  return projectId === undefined ? `/api/chats/${id(whose)}/papers${what}` : `/api/projects/${id(projectId)}/papers${what}`;
};

/** Which files are named in these events. It changes nothing: there are only too many of them for an address. */
export const readPapers = (chatId: string, seqs: number[]) =>
  request<{ papers: Record<string, Paper[]> }>("POST", papers(chatId), { body: { seqs } });

/** What was made, changed or given in a chat, the newest first. */
export const readPapersOfChat = (chatId: string) => request<{ papers: PaperOfChat[] }>("GET", papers(chatId));

export const lookAtPaper = (chatId: string, path: string, signal?: AbortSignal) =>
  request<Sight>("GET", papers(chatId, `/look?path=${id(path)}`), { signal });

export const readPaperText = (chatId: string, path: string, signal?: AbortSignal) =>
  request<PaperText>("GET", papers(chatId, `/text?path=${id(path)}`), { signal });

export const readPaperTable = (chatId: string, path: string, sheet: number, signal?: AbortSignal) =>
  request<PaperTable>("GET", papers(chatId, `/table?path=${id(path)}&sheet=${sheet}`), { signal });

/** What lies in a folder or in an archive. */
export const lookInside = (chatId: string, path: string, signal?: AbortSignal) =>
  request<PaperInside>("GET", papers(chatId, `/inside?path=${id(path)}`), { signal });

/** A page in HTML, for a locked frame and nothing else. */
export const lockedPageAddress = (chatId: string, path: string, version: string) =>
  papers(chatId, `/locked?${new URLSearchParams({ path, v: version })}`);

/** A page, or a whole picture, drawn by the Mac. `version` makes another address of another file. */
export const pageAddress = (chatId: string, path: string, version: string, width: number, page = 1) =>
  papers(chatId, `/page?${new URLSearchParams({ path, page: `${page}`, width: `${width}`, v: version })}`);

/** The file as it is. */
export const paperAddress = (chatId: string, path: string, version: string) =>
  papers(chatId, `/file?${new URLSearchParams({ path, v: version })}`);

/** The same, to be saved. */
export const savedPaperAddress = (chatId: string, path: string) => papers(chatId, `/file?path=${id(path)}&save=true`);

/** In the program that it belongs to, or selected in the Finder. Only from a window of the app. */
export const openPaperOnMac = (chatId: string, path: string, show: boolean) =>
  request("POST", papers(chatId, "/open"), { body: { path, show } });

export const readDevices = () => request<Device[]>("GET", "/api/devices");

export interface DeviceLink {
  url: string;
  expiresAt: string;
  /** For a computer that cannot see the code. Only for a link to the public address. */
  letters?: string;
  lettersUntil?: string;
  /** They bring a guest for an hour, and nobody who stays. */
  guest?: boolean;
}
/** `here`: for a browser on this very Mac, though there is an address for others. */
/** `where`: for a browser on this Mac, or for a device in the network at home. Otherwise for one that comes from anywhere. */
export const createDeviceLink = (where?: "here" | "near") =>
  request<DeviceLink>("POST", `/api/devices/link${where ? `?${where}=true` : ""}`);

/** What the letters beside the last link of this device bring from now on. */
export const lettersBring = (guest: boolean) => request<object>("PATCH", "/api/devices/link", { body: { guest } });

/** The entrance (apps/server/src/entrance.rs). The first three are for a browser that nobody knows yet. */

/** Without a code the devices are asked, and `asks` is what to wait with. */
export const enter = (password: string, code: string, guest: boolean) =>
  request<LetIn & { asks?: Ticket }>("POST", "/api/entrance/enter", { body: { password, code, guest } });

/** Answers after 20 seconds at the latest, with a yes or with how it stands. */
export const waitForYes = (ticket: string, signal: AbortSignal) =>
  request<LetIn & { state?: WhyNot | "waits" }>("POST", "/api/entrance/wait", { body: { ticket }, signal });

export const enterWithLetters = (letters: string, guest: boolean) =>
  request<LetIn>("POST", "/api/entrance/letters", { body: { letters, guest } });

export const readEntrance = () => request<Entrance>("GET", "/api/entrance");

/** What shows that it is the person, beside the face. On the Mac nothing is needed: macOS asks for a finger. */
export interface Proof {
  old?: string;
  code?: string;
}

/** On the Mac it takes as long as the person needs to confirm it. */
const FOR_THE_OWNER = 130_000;

/** `null` takes it away. With the first one come the codes. */
export const setPassword = (password: string | null, proof: Proof = {}) =>
  request<{ codes?: string[] }>("POST", "/api/entrance/password", { body: { new: password, ...proof }, timeout: FOR_THE_OWNER });

export const makeCodes = (proof: Proof = {}) =>
  request<{ codes: string[] }>("POST", "/api/entrance/codes", { body: proof, timeout: FOR_THE_OWNER });

/** Whether that was the number on the other screen. */
export const answerKnock = (knockId: string, number: number) =>
  request<{ in: boolean }>("POST", "/api/entrance/answer", { body: { id: knockId, number } });

/** "This is not me." */
export const refuseKnock = (knockId: string) => request("POST", "/api/entrance/refuse", { body: { id: knockId } });

export const openEntrance = () => request("POST", "/api/entrance/open");

/** What stands on this page for the printer comes out of it, with nothing else. Only in a window of the app: a browser does that by itself. */
export const printPage = () => request("POST", "/api/app/print");

export const removeDevice = (deviceId: string) => request("DELETE", `/api/devices/${id(deviceId)}`);

const changes = (chatId: string) => `/api/chats/${id(chatId)}/changes`;

/** What has changed in the folder of the chat since it began. With a path only this file, and then all of it. */
export const readChanges = (chatId: string, path?: string, signal?: AbortSignal) =>
  request<Changes>("GET", path === undefined ? changes(chatId) : `${changes(chatId)}?path=${id(path)}`, { signal });

/** Refused with `changed` when the file is another one by now. */
export const mendLines = (chatId: string, mending: Mending) => request<Mended>("PATCH", changes(chatId), { body: mending });

/** Before a message, or, with a version alone, how the files were when that was left. */
export interface PlaceBefore {
  seq?: number;
  way?: string;
}

const before = (chatId: string) => `/api/chats/${id(chatId)}/before`;

/** What files can go back to how they were then. Nothing changes by asking. */
export const readFilesBefore = (chatId: string, { seq, way }: PlaceBefore, signal?: AbortSignal) => {
  const place = [...(seq === undefined ? [] : [`seq=${seq}`]), ...(way === undefined ? [] : [`way=${id(way)}`])];
  return request<FilesBefore>("GET", `${before(chatId)}?${place.join("&")}`, { signal });
};

/** Files alone, without a message. Refused with `changed` when somebody else has been there since the list was read. */
export const returnFiles = (chatId: string, wish: { key: string } & PlaceBefore & FilesWish) =>
  request<FilesReturned>("POST", before(chatId), { body: wish });

export const undoFiles = (chatId: string, undo: { key: string; moment: string }) =>
  request<FilesReturned>("POST", `${before(chatId)}/undo`, { body: undo });

/** How much room all of it takes. */
export const sizeOfFilesBefore = () => request<{ bytes: number }>("GET", "/api/before");

export const forgetFilesBefore = () => request("DELETE", "/api/before");
