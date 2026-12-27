// The contract with the core. See docs/api.md. Keep in step with apps/server/src/api.rs.

export type Provider = "claude" | "codex" | "antigravity";

export interface Model {
  id: string;
  name: string;
  hint?: string;
  /** How hard it can think, from the least on. Missing when there is nothing to choose. */
  levels?: Level[];
  /** The one of them that it takes by itself, as its program is set up on that Mac. */
  usual?: string;
  /** What the program calls it in its answers, when that is another name. */
  full?: string;
}

export interface Level {
  id: string;
  name: string;
  /** What the program says about it. */
  hint?: string;
}

/** By the names of the program. What is missing is as usual (`mind/mind.ts`). */
export interface Mind {
  model?: string;
  effort?: string;
}

/** The same as words for people. */
export interface Works {
  model: string;
  effort?: string;
}

/** What a member does that is not as usual, and has again when it is given back. */
export interface HadMind extends Mind {
  id: string;
  /** As usual would be another model for a conversation that has begun, and that one has to read all of it. */
  anew?: true;
}

export interface LimitWindow {
  /** Stable within an account, e.g. "five_hour". */
  key: string;
  /** In the language of the core, ready to show: "5 часов", "Week". */
  label: string;
  /** Percent spent, 0 to 100. */
  used: number;
  resetsAt?: string;
}

export type AccountStatus = "checking" | "ready" | "signed_out" | "not_installed" | "problem";

export interface Account {
  /** "claude/own", "codex/work" */
  id: string;
  /** Grows with every change. Of two copies the one with the greater number is the newer. */
  rev: number;
  provider: Provider;
  name: string;
  /** The login this Mac already has. It cannot be removed. */
  own: boolean;
  status: AccountStatus;
  problem?: string;
  email?: string;
  plan?: string;
  /** The stored login ends at this moment and has to be renewed before it. */
  signInEnds?: string;
  limits: LimitWindow[];
  limitsCheckedAt?: string;
  /** Empty until the program has named them. */
  models: Model[];
  /** The model that the program takes by itself, as it is set up on that Mac. */
  usual?: string;
  /** What it asks about when nobody has chosen a mode for it here. Missing when it does not say. */
  byItself?: ByItself;
}

/** `crates/core/src/by_itself.rs` says what each of them means. */
export type ByItself =
  | "asks_about_all"
  | "asks_about_commands"
  | "decides"
  | "asks_nothing"
  | "only_plans"
  | "leaves_out"
  | "works_inside"
  | "stays_inside"
  | "only_reads";

export interface Project {
  id: string;
  name: string;
  path: string;
  /** Folders with context that lie beside it: calls, plans, notes, like a vault of Obsidian. */
  sources?: string[];
  /** Those of the folders for all projects that its agents are not told about. */
  unwanted?: string[];
  /** It lives on another Mac, and only its name is known here. Put there by the page (src/macs/everywhere.ts). */
  mac?: OtherMac;
}

/** A project or a role of another Mac, without its folder or its words. */
export interface Named {
  id: string;
  name: string;
}

/** Another Gorynych whose chats stand here as well. Every id of its things begins with `~ID~`. */
export interface OtherMac {
  id: string;
  name: string;
  address: string;
  /** "strange": it does not let this Mac in any more, and nothing of it is left here. */
  state: "looking" | "here" | "away" | "strange";
  /** With "away": when it has last said something. Missing when that was never. */
  since?: string;
  /** With "away": it does answer, and something on the way opens the sealed line to it, so nothing goes over that. */
  opened?: true;
  /** Grows when what was read of its chats does not count any more. */
  rev: number;
  projects: Named[];
  roles: Named[];
}

/** One thing that has changed on another Mac. The same words as for this one. */
export type PushFromThere = Extract<Push, { type: "chat" | "chat_gone" | "event" | "live" | "live_tool" }>
  | { type: "projects"; projects: Named[] }
  | { type: "roles"; roles: Named[] };

/** How a folder with context is at this moment. */
export interface ContextFolder {
  path: string;
  /** "gone": somebody has moved it, or its drive is not connected. "refused": macOS does not let the app in. */
  access: "there" | "gone" | "refused";
  /** How many files with text it has. */
  notes: number;
  /** There are more, and only so many of the newest are looked through for the page and the overview. */
  most?: number;
  /** When the newest note was changed. */
  changed?: string;
  /** Which agent has looked in there last. */
  read?: { at: string; chatId: string; provider: Provider };
}

/** What a member may do without asking, see docs/api.md. "program" leaves it to the settings of the program itself. */
export type Mode = "program" | "ask" | "edits" | "auto" | "full" | "plan";

/**
 * Where the work of an agent ends, each a step further than the one before it. "task": there is no line, and the task says it.
 * Merging and publishing are beyond all of them.
 */
export type Finish = "task" | "files" | "commit" | "branch" | "draft" | "ready";

/**
 * What an agent leaves alone. "lose" is whatever cannot be brought back, "comments" are all words in the name of the person,
 * "web" are pages and searches. Nobody can see what costs "money", so that one is only asked for.
 */
export type Never = "main" | "lose" | "keys" | "comments" | "publish" | "money" | "packages" | "web";

/** How far agents go by themselves in one place. What is missing comes from the place above. */
export interface Bounds {
  finish?: Finish;
  /** `false` where a place above has it and this one does not want it. */
  never?: Partial<Record<Never, boolean>>;
  /** What is fine and what is not, as the person has written it. */
  words?: string;
}

/** What a folder brings that runs by itself, see "What a folder brings" in docs/api.md. */
export type BroughtKind = "hook" | "helper" | "variables" | "rights" | "server" | "plugin" | "skill" | "settings" | "unreadable";

export interface BroughtThing {
  /** The program that would take it. */
  of: Provider;
  kind: BroughtKind;
  /** The moment of a hook, with what it is for behind a colon. The name of a server, a setting, a skill. */
  name: string;
  /** The command as it is written there, the address, the names of the variables. */
  what: string;
  /** The whole path of the file where it stands. */
  file: string;
  /** Nobody has allowed it. These come first. */
  isNew: boolean;
  /** It takes the conversation somewhere else, or it is a hook that answers for the person. */
  isGrave: boolean;
}

export interface Brought {
  /** "asks": the programs work without it, and the person has not said anything yet. "without": the person wants it so. */
  state: "open" | "asks" | "without";
  /** Names all of it. An answer is only good for what was seen. */
  version: string;
  things: BroughtThing[];
}

/** A project about which something was answered. */
export interface Trusted extends Brought {
  projectId: string;
  /** Missing while nothing was ever allowed. "earlier": somebody had worked there before anybody was asked. */
  how?: "person" | "earlier" | "terminal";
  at?: string;
  /** So much more is allowed for its other branches and working copies. */
  elsewhere: number;
}

/** Wherever they are set, by id. */
export interface BoundsOfAll {
  everywhere: Bounds;
  projects: Record<string, Bounds>;
  chats: Record<string, Bounds>;
}

export type MemberState = "idle" | "starting" | "working" | "waiting";

export interface Member {
  id: string;
  chatId: string;
  accountId: string;
  provider: Provider;
  accountName: string;
  /** What was chosen for this one. Without it a conversation keeps its model, and the rest is as usual: the setting `minds`. */
  model?: string;
  effort?: string;
  /** What works in the answer that is being written, as the program has said it. */
  works?: Mind;
  /** What its conversation goes on with by itself: the model that it has, and its effort as long as nobody has ever said which to take. */
  keeps?: Mind;
  mode: Mode;
  /** "waiting" means it has asked the person something. */
  state: MemberState;
  /** Messages that wait until it is free. */
  queued: number;
  /** The mode, the model or the effort was changed in the middle of an answer, and the program takes it only for the next one. */
  later?: boolean;
  /** The part it plays: the id of a role. */
  role?: string;
  /** What the person could say next, in the words of its program. Until the next message. */
  suggestion?: string;
}

/** What had just happened when something was said. */
export type Sign = "start" | "plan" | "push" | "commit" | "error" | "question" | "tests" | "changes";

/** Something that the person and the agents have done together. `who` are the programs in the order of the story. */
export interface Deed {
  /** The page knows the words and the picture of each, and leaves out what it does not know. */
  id: string;
  at: string;
  /** It may be gone since. */
  chatId: string;
  who?: Provider[];
}

export interface Chronicle {
  /** The newest first. */
  done: Deed[];
  /** On their way, as far as they can be counted. */
  near: { id: string; have: number; of: number }[];
}

/** A quick reply that comes from how the person talks. */
export interface Reply {
  words: string;
  /**
   * `said`: said again and again. `meant`: a model has written it from what was said. `own`: it is in the person's own set,
   * and this is its moment.
   */
  by: "said" | "meant" | "own" | "brought";
  /** How often it was said. */
  times?: number;
  /** When it is said more often than not. */
  sign?: Sign;
  /** What it means, when the page has words of its own for the same. */
  concept?: "yes" | "continue" | "left" | "check" | "test" | "show";
}

/** A message that waits until somebody it is for is free. Until then it can be changed. */
export interface Waiting {
  id: string;
  text: string;
  to: string[];
  files?: Attachment[];
  /** By the clock, not by the person. */
  repeated?: boolean;
  at: string;
  /** Somebody is changing it right now, maybe on another device, and nothing goes past it meanwhile. */
  editing?: boolean;
  /** The work was stopped for it, and it goes as soon as that has ended. */
  first?: boolean;
  /**
   * It was to go into the running work. "given": the program has it, reads it at the next pause of its answer, and then it
   * stands in the chat. "refused": the program takes nothing in the middle, and it stays before all others.
   */
  now?: "given" | "refused";
}

/** What somebody has begun to write and not sent. It waits wherever the chat is opened next. */
export interface Begun {
  id: string;
  /** Missing for a chat that has not begun yet. */
  chatId?: string;
  words: string;
  files?: Attachment[];
  choice?: Choice;
  version: Version;
  at: string;
  /** Where it was written. Missing for the app on this Mac. */
  device?: string;
}

/** Which page has changed it last, and how many changes that page had made by then. */
export interface Version {
  page: string;
  change: number;
}

/** What was chosen beside the words. The core keeps it and does not understand it. */
export type Choice =
  /** Whom it is for, when that is not the usual (together/recipients.ts). */
  | { kind: "words"; turned?: readonly string[]; once?: readonly string[] }
  /** A new chat. By account, because there are no members yet. */
  | {
      kind: "new";
      projectId?: string;
      chosenIn?: string;
      folder?: string;
      newCopy?: string;
      placedFor?: string;
      members?: Record<string, { model?: string; effort?: string; mode: Mode; role?: string; before?: Mode; byHand?: boolean }>;
      check?: Check | null;
      bounds?: Bounds;
    }
  /** It was sent and has not reached the Mac. `missing`: the names of files that were still on their way with it. `problem`: why. */
  | {
      kind: "unsent";
      to: string[];
      now?: boolean;
      missing?: string[];
      problem?: string;
      instead?: number;
      way?: string;
      returns?: FilesWish;
    };

/** Why the line stands still although nobody is at work. */
export interface Held {
  by: "stopped" | "failed";
  /** Whose last answer has ended so. */
  members: string[];
  /** When the limit comes back that has run out. */
  until?: string;
  /** The person has said that the line goes on by itself then. */
  goesOn?: boolean;
}

export interface Chat {
  id: string;
  /** Grows with every change. Of two copies the one with the greater number is the newer. */
  rev: number;
  projectId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  /** In the trash since this moment. It is erased for good 30 days later. */
  deletedAt?: string;
  /** What was said while somebody was at work and is still to be said, in its order. */
  line?: Waiting[];
  held?: Held;
  members: Member[];
  /** Those who have left. What they said stays, and needs a name. */
  former?: Former[];
  /** An answer has ended or something is being asked, and the person has not looked yet. */
  unread: boolean;
  /** How the last answer has ended. */
  outcome?: TurnStatus;
  /** Somebody looks at what the others have done, without being asked every time. */
  check?: Check;
  /** Where the person has put it on the board, in words of the page (src/board/columns.ts). */
  stage?: string;
  /** Where it stands, in one line of its overview (`Brief`). Missing until that was written, and when the last try has failed. */
  stands?: string;
  /** What the last piece of work has left to the person: so many lines of the overview are open. Missing when none is. */
  yours?: Yours;
  /** The working copy it works in. Missing when that is the folder of the project. */
  folder?: string;
  /** The folder of its project, only when that is not in the list. */
  place?: string;
  /** Where it has gone its own way from another chat. */
  branch?: Branch;
  /** Where there is more than one version of what was said. */
  versions?: Versions[];
  /** Another one when something before the end of the chat is not what it was. Then its events are read anew. */
  turned?: number;
}

export interface Branch {
  chatId: string;
  /** The last message there that both have, 0 for none. */
  seq: number;
  /** The last event here that comes from there. */
  end: number;
}

/** Several versions of a message with everything after it, or of the answer of one member to it. */
export interface Versions {
  /** The message that stands there. */
  seq: number;
  /** Whose answer to it has several. Without it, it is the message itself. */
  memberId?: string;
  /** From the oldest to the newest. `null` is the one that stands there. */
  ways: (string | null)[];
}

/** A chat as it is in another version: these events, in place of what it has from the first of them on. */
export interface View {
  from: number;
  events: ChatEvent[];
  /** An empty name leads back to the chat as it is. */
  versions: Versions[];
}

export type TurnStatus = "done" | "stopped" | "failed";

export interface Former {
  id: string;
  provider: Provider;
  accountName: string;
}

export interface Question {
  id: string;
  question: string;
  header?: string;
  many: boolean;
  options: { label: string; description?: string }[];
}

/** A file beside the words of a message. See "Pictures and files" in docs/api.md. */
export interface Attachment {
  id: string;
  name: string;
  /** In bytes. */
  size: number;
  /** It can be drawn, and this is how large it is. */
  picture?: Extent;
}

export interface Extent {
  width: number;
  height: number;
}

// Files that a chat speaks of, see docs/api.md

export type PaperKind =
  | "pdf"
  | "picture"
  | "markdown"
  | "code"
  | "text"
  | "table"
  | "document"
  | "slides"
  | "sound"
  | "film"
  /** In HTML. */
  | "page"
  | "archive"
  | "folder"
  | "other";

/** Why a file is not shown. */
export type Why =
  | "not_named"
  | "gone"
  | "secret"
  /** macOS does not let the app in there. */
  | "closed"
  /** A folder as large as the home folder or the desktop: what lies there was never meant for a chat. */
  | "wide"
  /** macOS asks about it at this moment, on the screen of the Mac. */
  | "asks"
  | "locked"
  | "broken"
  | "too_much"
  | "too_long"
  | "not_drawn";

/** A file on the Mac, as it is named in the words of a chat. */
export interface Paper {
  /** Letter by letter as it stands there. */
  said: string;
  /** The whole of it. Every request for the file takes this. */
  path: string;
  name: string;
  kind: PaperKind;
  line?: number;
  size?: number;
  changed?: string;
  but?: Why;
}

/** A file that agents have made or changed in a chat, or that they were given there. */
export interface PaperOfChat extends Pick<Paper, "path" | "name" | "kind"> {
  size: number;
  changed: string;
  /** `used`: it was there, and an agent has only looked into it. */
  how: "made" | "changed" | "given" | "used";
  /** The last time. */
  at: string;
  /** Who it was. Without it the person has given it. */
  memberId?: string;
  /** Everybody who has looked into it. */
  usedBy?: string[];
  /** The person has given it, whatever has become of it since. */
  given?: boolean;
}

/** What has to be known of a file before it is shown. */
export interface Sight {
  path: string;
  name: string;
  /** By what is in it, and not only by its name. */
  kind: PaperKind;
  size: number;
  changed: string;
  /** Another one as soon as the file is another one. */
  version: string;
  /** The member of this chat that has made it or changed it last. */
  by?: string;
  /** Of every page, in points. */
  sizes?: [width: number, height: number][];
  /** `plain`: this browser can show the file itself. */
  picture?: Extent & { plain: boolean };
  /** There is more of it than the first page, and only the program that has made it can show that. */
  onlyFirst?: boolean;
  /** It is there and may be opened, and still cannot be shown. */
  but?: Why;
}

/** What stands in a table: only words, or words as they look there. `ink` is the colour of the letters on a coloured ground. */
export type Cell = string | { text: string; bold?: boolean; fill?: string; ink?: string; end?: boolean };

/** One sheet of a table. */
export interface PaperTable {
  /** The names of all of them. A file of plain text has none. */
  sheets: string[];
  rows: Cell[][];
  /** Rows that are there as well. Nobody reads so many. */
  more?: number;
}

/** What lies in a folder or in an archive. */
export interface PaperInside {
  entries: {
    /** With the folders before it, in an archive. */
    name: string;
    kind: PaperKind;
    size?: number;
    /** With this it can be opened. What is in an archive has none. */
    path?: string;
  }[];
  /** So many are there as well. */
  more?: number;
}

/** What git says of a file that is not as it was in the last commit. */
export type FileState = "changed" | "new" | "gone" | "moved";

/** Who has changed a file last, as far as programs say so. */
export interface Hand {
  chatId: string;
  memberId: string;
  at: string;
}

/** Something that lies in the folder of a project. */
export interface FolderItem {
  name: string;
  kind: PaperKind;
  size?: number;
  state?: FileState;
  /** Of a folder: so many files in it are not as they were. */
  holds?: number;
  /** git was told to leave it out. */
  quiet?: boolean;
  /** Keys and logins. It is there and never opened. */
  secret?: boolean;
  by?: Hand;
}

/** The folders of a tree that are open. */
export interface Folders {
  /** The uppermost folder: that of the project, or a working copy. */
  at: string;
  version: string;
  /** By their way from the uppermost one, which is "". Missing when nothing has changed since the version that was named. */
  folders?: Record<string, { items: FolderItem[]; more?: number }>;
  /** Files that are not as they were in the last commit. Missing without git. */
  changed?: number;
  /** git has not answered yet. */
  waits?: boolean;
}

/** Files below the uppermost folder, wherever they lie. */
export interface Finds {
  files: FoundFile[];
  more?: number;
}

export interface FoundFile {
  /** Its way from the uppermost folder. */
  way: string;
  kind: PaperKind;
  state?: FileState;
  /** How it was called before. */
  from?: string;
  secret?: boolean;
  by?: Hand;
}

/** What is written in a file. */
export interface PaperText {
  text: string;
  /** There is more of it than this. */
  cut?: boolean;
}

/** What an action would have been. "unclear": nobody could read it, so it may have been anything. */
export type Act =
  | "commit"
  | "commit_main"
  | "push"
  | "push_main"
  | "draft"
  | "ready"
  | "merge"
  | "write"
  | "publish"
  | "lose"
  | "packages"
  | "keys"
  | "web"
  | "unclear";

// What has changed in the folder of a chat, see docs/api.md

export interface Changes {
  /** Without git nobody knows how the files were before. */
  noGit?: boolean;
  /** Those that agents of this chat have written first, in the order in which they did it, then all others. */
  files: Change[];
  /** There are more than anybody would read. */
  more?: boolean;
}

/** A file that is not as it was when the chat began. */
export interface Change {
  /** The whole of it. Every request for the file takes this. */
  path: string;
  /** Inside of the folder of the chat. */
  name: string;
  kind: PaperKind;
  state?: "new" | "gone" | "moved";
  /** How it was called before. */
  from?: string;
  /** In lines. */
  added: number;
  removed: number;
  /** Another one as soon as the file is another one. Missing when the file is gone. */
  version?: string;
  /** What was done to it in this chat, the oldest first. Empty when nobody here has said that they did it. */
  steps: ChangeStep[];
  places: ChangePlace[];
  /** What was said about a line of it, here in the chat. */
  said: LineRemark[];
  /** Why its lines are not here. Of a `large` one they come when it is asked for alone. */
  but?: "secret" | "binary" | "large";
}

/** One action of somebody who has written into the file. */
export interface ChangeStep {
  seq: number;
  /** Missing for the person. */
  memberId?: string;
  at: string;
  /** What was said right before it, or, when it was done in silence, after it. */
  why?: { seq: number; text: string };
}

/** Lines that have changed, with up to three around them. */
export interface ChangePlace {
  /** The number of its first line before and now. */
  old: number;
  now: number;
  lines: ChangeLine[];
}

/** `by`: which of the steps has brought it or taken it away. */
export type ChangeLine = [sign: " " | "+" | "-", text: string, by: number | null];

export interface LineRemark {
  seq: number;
  /** Missing for the person. */
  memberId?: string;
  at: string;
  /** The number that the line had then. */
  line: number;
  /** The last one, when several were meant. */
  to?: number;
  text: string;
}

/** Other lines in the place of some, by the hand of the person. */
export interface Mending {
  path: string;
  /** The file that the person has seen. */
  version: string;
  /** The first line and the last, counted from 1. With `to` right before `from` nothing is taken away. */
  from: number;
  to: number;
  lines: string[];
}

export interface Mended {
  version: string;
  /** What stood there before. With it this can be undone. */
  was: string[];
}

// Files that go back to how they were before a message, see docs/api.md

/** What can go back, and what cannot. */
export interface FilesBefore {
  /** Why nothing can. */
  no?: "off" | "never" | "late" | "moved" | "gone" | "branch" | "too_much" | "broken";
  files: FileBefore[];
  /** So many others are not as they were either, and what is put aside has nothing to do with it. */
  others?: number;
  /** Commits that were made since then. They stay. */
  commits?: number;
}

export interface FileBefore {
  /** Inside of the folder of the chat. */
  name: string;
  path: string;
  kind: PaperKind;
  /** It becomes what it was; it goes, because it was not there; it is there again; only the lines of what is put aside go. */
  how: "back" | "goes" | "returns" | "lines";
  /** Nobody else has had it in hand since then, so it goes back unless the person says otherwise. */
  ours: boolean;
  /** No agent has named it: it was touched while a command of one ran. */
  byCommand?: boolean;
  /** Who else has had it in hand. It goes back only when the person says so. */
  by?: FileHand[];
  /** Why it cannot go back. */
  but?: "large" | "link" | "filter" | "order" | "key" | "lost";
  /** How it stands there now. */
  version: string;
}

/** `you`: the person, or a program of theirs. */
export type FileHand = { who: "you" } | { who: "member"; memberId: string } | { who: "chat"; chatId: string; title: string };

/** What the person wants to have back, as they have seen it. */
export interface FilesWish {
  files: { name: string; version: string }[];
  /** All of it: also what the same answers have changed since the list was read. */
  rest: boolean;
}

export interface FilesReturned {
  files: string[];
  stayed?: string[];
  /** With it this can be undone. */
  moment: string;
}

/** What an agent does. */
export interface ActionName {
  id: string;
  name: string;
  /** The fact in one line: the command, the file, the address. */
  title: string;
  /** What the agent says that it is for. Only its word: whatever decides something looks at the title. */
  about?: string;
  /** All of it, where the title says less: a long command, or one of several lines. */
  whole?: string;
}

export type EventBody =
  /** `repeated`: said by the clock, not by the person. `offered`: a quick reply, sent as it stood there. */
  | { kind: "user"; text: string; to: string[]; files?: Attachment[]; repeated?: boolean; offered?: boolean }
  | Relay
  | { kind: "answer"; text: string }
  /** Without a member it is what the person has changed by hand. */
  | ({ kind: "tool"; detail?: string; failed: boolean } & ActionName)
  | {
      kind: "ask";
      id: string;
      tool: string;
      title: string;
      detail: string;
      questions?: Question[];
      /** `server/tool`: it can be allowed for good. */
      always?: string;
      /** What of it is beyond the boundaries, the furthest at the end: this is why somebody is asked. */
      beyond?: Act[];
      /** It can be taken back and wants nothing of anybody else, so a yes needs no more than the question itself. */
      light?: boolean;
    }
  | {
      kind: "ask_done";
      id: string;
      allowed: boolean;
      answers?: Record<string, string[]>;
      withdrawn?: boolean;
      /** The mode said yes, not the person. */
      auto?: boolean;
    }
  /**
   * What it wanted to do is beyond its boundaries. In a mode without questions it was refused, and it goes on with the rest. When
   * the person allows it later, there is an `ask_done` for it.
   */
  | { kind: "refused"; id: string; tool: string; title: string; detail?: string; beyond: Act[] }
  /** This member has read a message in the middle of its answer. What it says from here on is about that one as well. */
  | {
      kind: "read";
      of: number;
      /** The message whose answer this was. Missing when it has begun a new answer with it. */
      during?: number;
    }
  | { kind: "turn"; status: TurnStatus; problem?: string; works?: Works }
  | { kind: "note"; text: string }
  /** The person has moved the chat to another project. Since then its agents work in another folder. */
  | { kind: "moved"; from: Spot; to: Spot }
  /** The person has put files of the folder back to how they were. */
  | {
      kind: "returned";
      /** By their way from the folder. */
      files: string[];
      /** So many more, when there are too many to name them all. */
      more?: number;
      /** These were wanted too and could not go back. */
      stayed?: string[];
      /** With it this can be undone. Missing in a branch. */
      moment?: string;
      /** This has undone the one with this moment. */
      undoes?: string;
    };

/** Where a chat works. */
export interface Spot {
  projectId: string;
  /** Of the project, as it was called then. */
  name: string;
  folder: string;
}

/** Events of a chat one after another, the oldest first. */
export interface Passage {
  events: ChatEvent[];
  /** There are older ones before them. */
  more: boolean;
  /** There are newer ones after them. Said only of a passage from the middle, which begins `around` or `after` an event. */
  later?: boolean;
}

export interface ChatEvent {
  seq: number;
  chatId: string;
  memberId?: string;
  at: string;
  body: EventBody;
}

export interface Live {
  chatId: string;
  memberId: string;
  /** Grows by one with every finished block of the member's answer. */
  block: number;
  text: string;
  /** What it is doing right now, e.g. a command. */
  tool?: ActionName;
}

export interface Device {
  id: string;
  name: string;
  createdAt: string;
  seenAt: string;
  current: boolean;
  /** Another Gorynych that comes in here, and no browser. */
  mac?: true;
  /** A guest at a computer of somebody else, let in until then. */
  endsAt?: string;
  /** The device whose link or yes has let it in. That one may be gone from the list. */
  by?: string;
  /** Those that have come by its links, and by theirs. */
  brought?: string[];
}

// Getting in without the phone, or without the Mac in reach. See "The entrance" in docs/api.md.

/** How it is set up. Without `setAt` there is no password, and nobody gets in like this. */
export interface Entrance {
  setAt?: string;
  codes?: { left: number; of: number; madeAt: string; usedAt?: string };
  /** Somebody has said "This is not me", and since then a password with a yes opens nothing. */
  shut: boolean;
  /** After five failures in a row nobody gets an answer until then. */
  restsUntil?: string;
}

/** Somebody outside has said the right password and waits for a yes, with one of these numbers on the screen. */
export interface Knock {
  id: string;
  /** The browser and the system that it says it has, in the words of the Mac. */
  name: string;
  /** For an hour, and not for good. */
  guest: boolean;
  choices: number[];
  endsAt: string;
  /** It has taken the place of another one that was waiting. */
  again: boolean;
}

/** What the one outside waits with. */
export interface Ticket {
  ticket: string;
  number: number;
  endsAt: string;
}

/** `code` is that of a link. A guest has got a cookie instead, and nothing is said. */
export interface LetIn {
  code?: string;
}

export type WhyNot = "not_me" | "wrong_number" | "late" | "replaced";

// The way from outside. See "From outside" and "Notices" in docs/api.md.

/** What stands between this page and the Mac. */
export type Needs = "make_key" | "show_face" | "link_or_face";

export interface Hello {
  connected: boolean;
  /** Always null on the Mac itself, also for a device that it does not know. */
  needs: Needs | null;
  /** This is one, for so long. Until `takesOffUntil` it may take devices off: it has come with a code, so one of them is lost. */
  guest?: { id: string; endsAt: string; takesOffUntil: string | null };
}

/** To be signed with a key that this device has. Bytes are base64url without padding, here and below. */
export interface FaceQuestion {
  challenge: string;
  /** The name that the key belongs to. */
  host: string;
}

/** To be answered with a key that is made for it. */
export interface KeyQuestion extends FaceQuestion {
  user: string;
}

export interface NewKey {
  client: string;
  attestation: string;
}

export interface Face {
  id: string;
  client: string;
  data: string;
  signature: string;
  /** What this device will be called if the Mac does not know it yet. */
  name: string;
}

export type Outside =
  | { step: "missing" | "off" | "starting" }
  | { step: "sign_in" | "approve" | "allow"; url: string }
  /** As far as the Mac can see. `why`: what is still missing, `problem` the same in the words of a program, English. */
  | { step: "opening"; address: string; why?: "certificate" | "relay" | "name" | "silence" | "refused"; problem?: string }
  /** `until`: when the sign-in to Tailscale ends. Missing when it does not. */
  | { step: "open"; address: string; until?: string }
  /** In the words of a program, English. */
  | { step: "broken"; problem: string };

/** The way through the network at home, for a device that comes without Tailscale. */
export interface Near {
  /**
   * "elsewhere": the Mac is in a network that the person has not called a home, and nothing listens there. "offline": it is in none at all. "missing": this build
   * cannot do it.
   */
  near: "missing" | "off" | "starting" | "open" | "elsewhere" | "offline" | "broken";
  /** Only while it is open. */
  address?: string;
  /** Why it is broken, in the words of a program, English. */
  problem?: string;
  /** Where a device begins that does not believe this Mac yet. */
  steps?: string;
  /** The beginning of the fingerprint of the certificate: "4F7A 21BC". */
  mark?: string;
  /** When a device has last come that believes this Mac. */
  came?: string;
}

/** The way tried from the Mac, because somebody who sits there wants to know whether a phone gets in. */
export interface Trial {
  /** Others on the net answer the Mac. */
  net: boolean;
  /** The relay of Tailscale that it is connected to, by its city. Without one nobody comes in from the internet. */
  relay?: string;
  /** A phone comes to the first by way of the internet, and to the second when it has the app of Tailscale. */
  outer: Door;
  inner: Door;
}

/** In how many milliseconds Gorynych has answered behind it, or why it has not. */
export interface Door {
  took?: number;
  /** "name": the address is not to be found from the Mac. "certificate": somebody else has answered there. */
  why?: "name" | "certificate" | "refused" | "busy" | "silence";
}

/** A time in which nobody could have come in from outside. */
export interface Pause {
  from: string;
  to: string;
  /**
   * - "closed": Gorynych itself was closed, for an update as well;
   * - "asleep": the Mac slept;
   * - "memory", "busy": it was on, and nothing on it moved, because it had no memory left or too much to do;
   * - "service": the way was good and the Mac awake, and only Gorynych itself has not answered;
   * - "line": nothing else on the net has answered the Mac either;
   * - "way": only the address was silent.
   */
  why: "closed" | "asleep" | "memory" | "busy" | "service" | "line" | "way";
  /** How many programs on the Mac wanted to work at once. 0 is not known. */
  load: number;
}

/**
 * The step at which the way from a phone to the Mac ends, as far as the phone can see:
 * - "offline": it is on no net at all;
 * - "no_internet": it is on one, and nobody answers;
 * - "no_tailscale": others answer, and Tailscale does not, through which the way leads;
 * - "stranger": somebody else has answered in the place of the Mac, as in the Wi-Fi of a hotel;
 * - "refused": all of them answer, and the address refuses at once, as with a VPN on the phone;
 * - "asleep", "silent": all of them answer, and the Mac does not. With the first it ran on its battery when it was heard last;
 * - "busy": the Mac is awake, and Gorynych on it has not answered in time;
 * - "slow": the Mac answers, and nothing larger gets through.
 */
export type WayEnds = "offline" | "no_internet" | "no_tailscale" | "stranger" | "refused" | "asleep" | "silent" | "busy" | "slow";

/**
 * How a question of a phone to the Mac has ended. A browser says nothing but that it has failed, so the time it took has to speak:
 * - "refused": at once. Nobody takes the connection, or the name leads nowhere: these two look the same from there;
 * - "broken": the connection was taken and broke off before the Mac had said a word;
 * - "silent": nothing has come for as long as a question waits;
 * - "busy": the keeper of the address has answered in the place of Gorynych;
 * - "wrong": somebody else has answered.
 */
export type Ending = "answered" | "refused" | "broken" | "silent" | "busy" | "wrong";

/** A time in which a phone did not get through, as it has written it down itself. */
export interface Miss {
  from: string;
  to: string;
  why: WayEnds;
  how?: Ending;
  /** Of the device. Missing when it is not connected any more. */
  name?: string;
}

/** What a phone has written down, with its own clock beside it. */
export interface Diary {
  now: string;
  misses: Omit<Miss, "name">[];
}

/** The last week from both sides, the oldest first. */
export interface Pauses {
  /** Missing when nobody has looked yet. */
  since?: string;
  pauses: Pause[];
  misses: Miss[];
}

/** Whether news come to this device while its page is closed. */
export interface NewsHere {
  /** What `applicationServerKey` has to be. */
  key: string;
  on: boolean;
  /** The person does not want them there, and has said so. Otherwise a lost subscription is made anew. */
  refused: boolean;
  last?: Sent;
}

/** What has become of a push. No word of a chat is in it. */
export interface Sent {
  at: string;
  what: "ask" | "done" | "try" | "door";
  /** What the service of the browser has answered, in the numbers of HTTP. Missing when it has not. */
  status?: number;
  /** Why not, in its own words, English. */
  why?: string;
}

/** Another device, as the Mac sees it: only those that get news or have got some. */
export interface PhoneNews {
  id: string;
  name: string;
  on: boolean;
  last?: Sent;
}

export type LoginStep = "starting" | "open_link" | "show_code" | "done" | "failed";

export interface Login {
  id: string;
  /** Grows with every change. Of two copies the one with the greater number is the newer. */
  rev: number;
  accountId: string;
  step: LoginStep;
  /** Open it on any device. */
  url?: string;
  /** "show_code": the person types this on the page behind `url`. */
  userCode?: string;
  /** "open_link": the page behind `url` gives a code, and it goes to POST /api/logins/:id/code. */
  wantsCode: boolean;
  problem?: string;
}

/** Belongs to the page: the core keeps the values and does not look into them. The same on every device. */
export type Settings = Record<string, unknown>;

/** Whether speech can be written down on this Mac. */
export interface Voice {
  ready: boolean;
  /** With the large model of another app. Our own needs a third of the memory and can be fetched. */
  borrowed?: boolean;
  /** How much of the model has come, 0 to 100, while it is being fetched. */
  fetched?: number;
  problem?: string;
  /** How much there is to fetch, in bytes. */
  size: number;
}

export interface State {
  accounts: Account[];
  projects: Project[];
  /** Folders with context that all projects know. */
  sources: string[];
  bounds: BoundsOfAll;
  chats: Chat[];
  roles: Role[];
  repeats: Repeat[];
  /** What was begun and not sent, what was changed last at the end. */
  begun: Begun[];
  logins: Login[];
  settings: Settings;
  /** In which language the core speaks right now. The setting `language` chooses it, and it may follow the Mac. */
  language: "ru" | "en";
  voice: Voice;
  /** Open in a terminal at this moment. */
  terminal: Session[];
  /** How far it is to add everything from the terminal, or how that has ended the last time. */
  bringing?: Bringing;
  /** What agents have left running after themselves. */
  left: Left[];
  /** Only while there is little room on the disk. */
  room?: Room;
  /** Only when there is something to say about it. */
  net?: Net;
  /** The app itself has fallen, and nobody has looked at it yet. */
  fall?: Fall;
}

/** Whether everybody who works on this Mac may go to the net, and what the person has made that depend on. */
export interface Net {
  /** Nobody may: every program is held where it is, and whatever is said to one waits. */
  cut?: Cut;
  vpn?: Vpn;
  /** macOS itself lets nobody on this Mac past the VPN. */
  lock?: Lock;
}

export interface Cut {
  since: string;
  /** Who has cut it: the person, or the VPN by going away. */
  by: "person" | "vpn";
}

/** The VPN without which nobody here goes to the net. */
export interface Vpn {
  kind: Tunnel;
  isThere: boolean;
}

/** Everything goes through it, or only what is meant for one network. */
export type Tunnel = "whole" | "beside";

export interface Lock {
  closes: Closes;
  /** It was tried a moment ago, and there is no way past. */
  holds: boolean;
}

/** Anthropic and OpenAI, or everything. */
export type Closes = "agents" | "all";

/** What stands still while the VPN is gone. Each of them includes the one before, and the last two are kept by macOS. */
export type Stops = "nobody" | "agents" | "sites" | "everything";

/** A program that an agent has started and that has outlived it: a server, a build that watches the files. */
export interface Left {
  id: string;
  chatId: string;
  /** As one would say it: `npm run dev`. */
  name: string;
  /** Where a browser on the Mac finds it. */
  ports?: number[];
  since: string;
}

/** `GET /api/health`: what works at this moment, and how much it holds. */
export interface Health {
  /** Since when the app runs. */
  since: string;
  /** The programs of the agents, with everything they have started. */
  programs: Running[];
  /** What is ours, apart from the agents. */
  parts: Part[];
  /** The Mac is short of memory: everything on it waits for the disk. */
  isTight: boolean;
}

export interface Running {
  memberId: string;
  chatId: string;
  since: string;
  /** In bytes. */
  memory: number;
  /** Percent of one core since the last question. Missing the first time. */
  processor?: number;
  /** At work, and since then nothing has come from it and nothing goes on in it. */
  silentSince?: string;
  /** It has finished, and is closed then. */
  restsUntil?: string;
}

export interface Part {
  what: "app" | "window" | "tunnel" | "ear";
  memory: number;
  processor?: number;
}

/** `GET /api/projects/:id/servers` */
export interface Servers {
  /** The oldest first. */
  runs: Server[];
  /** What has run here and can be started again, the latest first. */
  rests: Resting[];
  /** The programs of the agents, without the servers that they have started. */
  agents: AtWork[];
}

export interface Server {
  id: string;
  /** As one would say it: `npm run dev`. */
  name: string;
  /** All of it, as one would type it. */
  command: string;
  folder: string;
  ports?: number[];
  since: string;
  /** In bytes, with everything it has started. */
  memory: number;
  /** Percent of one core since the last question. Missing the first time. */
  processor?: number;
  /** Missing when the person has started it in a terminal. */
  chatId?: string;
  /** Under this name it can be started once more. */
  kept?: string;
  /** The person has started it from here already, so nobody asks any more. */
  isKnown: boolean;
  /** It was started from here, and what it says is kept. */
  hasLog: boolean;
}

export interface Resting {
  kept: string;
  name: string;
  command: string;
  folder: string;
  chatId?: string;
  /** When it was last seen at work. */
  at: string;
  isKnown: boolean;
  hasLog: boolean;
}

export interface AtWork {
  chatId: string;
  memberId: string;
  memory: number;
  processor?: number;
}

/** `GET /api/projects/:id/containers` */
export interface Containers {
  /** "off": it is there and does not run. It is never started from here. */
  docker: "missing" | "off" | "on";
  /** There is a file for `docker compose` in the folder of the project. */
  hasCompose: boolean;
  all: Container[];
}

export interface Container {
  id: string;
  name: string;
  image: string;
  /** Those of one `docker compose` belong together. */
  group?: string;
  ports?: number[];
  runs: boolean;
  /** It runs, and says itself that something is wrong with it. */
  isIll: boolean;
  /** In bytes. Missing when it rests. */
  memory?: number;
  processor?: number;
}

/** `GET /api/health/disk`: what of ours lies there, the largest first. In bytes. */
export interface Disk {
  left: number;
  places: { what: "chats" | "files" | "before" | "skills" | "voice" | "accounts" | "drawn" | "copies" | "other"; size: number }[];
  /** So much of it comes back by itself when it is needed again. */
  spare: number;
}

/** `GET /api/projects/:id/history`: the commits of a project, the newest first, and never one before what came out of it. */
export interface History {
  commits: HistoryStep[];
  /** There are older ones. */
  more: boolean;
  /** The branch in which everything comes together, and the commit at which it stands: here or on the server, whichever is further. */
  trunk?: string;
  tip?: string;
  /** So many branches are only on a server, and were not asked for. */
  others: number;
}

/** One commit. */
export interface HistoryStep {
  hash: string;
  /** Of a merge the first one is the branch that it went into. */
  parents: string[];
  subject: string;
  /** As git has it. Agents commit in the name of the person. */
  who: string;
  mine?: boolean;
  /** When it came to be where it is. Of one that was moved this is later than the day on which it was written. */
  at: string;
  /** No server has it yet, as far as git knows. Never said where there is no server at all. */
  alone?: boolean;
  /** What leads right to it. */
  names?: HistoryName[];
  /** The chat in which it was made, and the member who did it. */
  chatId?: string;
  memberId?: string;
}

export interface HistoryName {
  /** `remote`: where a branch stands elsewhere, as far as git has heard of it the last time. */
  kind: "branch" | "remote" | "tag";
  name: string;
}

/** What one commit has changed. */
export interface HistoryChanges {
  /** What its message says below the first line, without the lines at its end that are for programs. */
  body?: string;
  files: HistoryFile[];
  /** On GitHub, if the project has a repository there and this commit is in it. */
  url?: string;
}

export interface HistoryFile {
  path: string;
  /** Lines. Missing for what has none, like a picture. */
  added?: number;
  removed?: number;
}

/** `GET /api/github/days`: how much the person has done on GitHub, day by day, over a year. */
export interface GithubDays {
  /** Who the person is there. Missing when GitHub could not be asked. */
  me?: string;
  /** The oldest first, up to today. */
  days: GithubDay[];
  /** In all of them. */
  total: number;
  at: string;
  problem?: string;
  lacks?: Tasks["lacks"];
  /** The command that helps. */
  repair?: string;
}

export interface GithubDay {
  /** `2026-12-27`, by the clock that the person has on GitHub. */
  day: string;
  many: number;
}

/** It went in circles until its stack was full, macOS needed the memory, a mistake in the code, or nobody has written down why. */
export type FallKind = "endless" | "memory" | "mistake" | "unknown";

/** One end of the app itself all of a sudden, as far as anything is known of it. */
export interface Fall {
  /** The last sign of life before it. No two have the same. */
  at: string;
  version: string;
  kind: FallKind;
  /** The how-manieth within an hour. */
  times: number;
  /** What macOS has written down of it. It comes a while after the fall, if at all. */
  trace?: string;
  /** What had gone on until then, the last at the end. */
  steps?: string;
  hand?: LookedThrough;
  /** What a model has made of it for the person. */
  explained?: string;
  seen: boolean;
}

/** The command of an agent that was being looked through at that moment. */
export interface LookedThrough {
  words: string;
  memberId: string;
  chatId?: string;
}

/** `GET /api/health/troubles`: one line for all the times that it was the same, within a week. */
export interface Mishap {
  /** The last time. */
  at: string;
  times: number;
  /** Missing when the app itself has ended all of a sudden. */
  problem?: string;
  chatId?: string;
  memberId?: string;
}

/** How things are with the disk that has the chats. */
export interface Room {
  /** Bytes that are left. */
  left: number;
  /** So much of what agents have said waits in the memory of the Mac until it can be written down. */
  waiting: number;
}

/** What news are heard as: somebody waits for the person, everybody in a chat has finished, or something went wrong. */
export type Sound = "asks" | "ready" | "wrong";

export type Push =
  /** `anew`: more was missed than is told one by one, and what the page holds of the chats is old. */
  | { type: "snapshot"; state: State; live: Live[]; lastSeq: number; anew?: boolean }
  | { type: "event"; event: ChatEvent }
  | { type: "live"; chatId: string; memberId: string; block: number; at: number; text: string }
  | { type: "live_tool"; chatId: string; memberId: string; tool: Live["tool"] | null }
  | { type: "chat"; chat: Chat }
  /** Erased for good. */
  | { type: "chat_gone"; id: string }
  | { type: "begun"; begun: Begun }
  /** It was sent, emptied or thrown away. */
  | { type: "begun_gone"; id: string }
  /** Everything about another Mac. It takes the place of what was held of it. */
  | { type: "mac"; mac: OtherMac & { chats: Chat[]; live: Live[] } }
  | { type: "mac_gone"; id: string }
  | { type: "there"; mac: string; push: PushFromThere }
  /** All of them, after a change. */
  | { type: "roles"; roles: Role[] }
  | { type: "repeats"; repeats: Repeat[] }
  | { type: "account"; account: Account }
  | { type: "account_gone"; id: string }
  | { type: "projects"; projects: Project[] }
  | { type: "sources"; sources: string[] }
  /** All of them, after a change. */
  | { type: "bounds"; bounds: BoundsOfAll }
  | { type: "net"; net: Net }
  /** `null`: it has been looked at. */
  | { type: "fall"; fall: Fall | null }
  /** What its folders bring is something else now, or was answered. */
  | { type: "trust"; projectId: string }
  | { type: "login"; login: Login }
  /** Called off by the person, maybe on another device. */
  | { type: "login_gone"; id: string }
  /** All of them, after a change. */
  | { type: "settings"; settings: Settings; language: State["language"] }
  | { type: "voice"; voice: Voice }
  | { type: "outside"; outside: Outside }
  | { type: "near"; near: Near }
  /** Only to whoever comes from outside: whether the Mac runs on its battery, at the beginning and with every change. */
  | { type: "power"; battery: boolean }
  | { type: "digest"; projectId: string; digest: Digest }
  | { type: "brief"; chatId: string; brief: Brief }
  /** All that are open in a terminal now. */
  | { type: "terminal"; sessions: Session[] }
  /** Without it: it was taken back. */
  | { type: "bringing"; bringing?: Bringing }
  | { type: "copies"; copies: Copies }
  /** All that agents have left running. */
  | { type: "left"; left: Left[] }
  /** `null`: there is enough room again. */
  | { type: "room"; room: Room | null }
  /** Some skill has changed: `GET /api/library` knows which. */
  | { type: "library" }
  /** One has come or gone: `GET /api/devices` has the new list. */
  | { type: "devices" }
  /** The password, the codes, or whether anybody is listened to: `GET /api/entrance` knows. */
  | { type: "entrance" }
  /** Somebody waits at the door, or nobody any more. A guest does not hear of it. */
  | { type: "knock"; knock: Knock | null }
  /** Something about this chat is worth telling the person, and an open page makes this sound. */
  | { type: "rings"; chatId: string; sound: Sound }
  | { type: "update"; update: Update };

export interface NewMember {
  accountId: string;
  model?: string;
  effort?: string;
  mode?: Mode;
  role?: string;
}

// Working together: parts, a check of the others, what can be called with a slash, the clock

/** A part that a member can play: what it is told before anything else. */
export interface Role {
  id: string;
  name: string;
  words: string;
  /** What a member with this part should begin with. Only a proposal. */
  mode?: Mode;
}

/** One that a model has written, or that is there to be taken. Nobody has kept it yet. */
export interface Sketch {
  name: string;
  words: string;
  mode?: Mode;
  /** What the model has seen that the person could use it for. */
  why?: string;
}

export interface Check {
  /** The member who checks. */
  by: string;
  /** How many times at most for one task, from 1 to 5. */
  rounds: number;
}

/** The core has given the word from one member to others by itself. `memberId` of the event is who has given it. */
export interface Relay {
  kind: "relay";
  /** Look at what has been done, or correct what was found. */
  what: "check" | "fix";
  /** What was said to the program. */
  text: string;
  to: string[];
  /** Whose work it is about. */
  of: string[];
  round: number;
  /** How many there could be when this was said. */
  rounds: number;
}

/** What a message can begin with after a slash. */
export interface Skill {
  name: string;
  description: string;
  /** What can be written after the name. */
  hint?: string;
  from: "project" | "yours" | "program";
  /** Who knows it. Empty: everybody. */
  only: Provider[];
}

/** 1 is Monday. The time is that of the Mac. */
export type Rule = { kind: "every"; minutes: number } | { kind: "at"; time: string; days: number[] };

/** A message that the Mac sends by itself, again and again. */
export interface Repeat {
  id: string;
  chatId: string;
  text: string;
  to: string[];
  rule: Rule;
  on: boolean;
  /** When it is said the next time. */
  next?: string;
}

// A project from above: the overview, the working copies, the tasks, the notes, and the limits over time

/** What has happened in a project, how far the plan is, what comes next and what must not be forgotten. */
export interface Digest {
  /** When it was written. Missing until the first time. */
  at?: string;
  lately: { text: string; chat?: string }[];
  plan?: Plan;
  next: Item[];
  remember: Item[];
  /** A new one is being written at this moment. */
  making?: boolean;
  /** Why the last try has failed. What was there before stays. */
  problem?: string;
}

export interface Plan {
  title: string;
  percent: number;
  steps: { text: string; done: boolean }[];
}

export interface Item {
  id: string;
  text: string;
  done: boolean;
  /** Written or corrected by the person: a new overview leaves these words alone. */
  byHand?: boolean;
  /** The chat it has come from. */
  chat?: string;
  /** In the overview of a chat: the `seq` of the message it has come from, and which member has said it. */
  from?: number;
  by?: string;
  /** With what it can be checked: an address, a path or a command that stands in that message letter by letter. */
  open?: string;
}

/** When nobody was here, for whoever has come back a short while ago. */
export interface Away {
  since: string;
  until: string;
}

/** How many lines of an overview wait for the person: to look at, and to decide. */
export interface Yours {
  check: number;
  decide: number;
}

/** What a chat is about and where it stands: for whoever comes back to one of many. */
export interface Brief {
  /** When it was written. Missing until the first time. */
  at?: string;
  /** In one sentence. `byHand`: in the words of the person. */
  about: string;
  byHand?: boolean;
  /** Where it is now, in one line for a list of many chats. The same as `Chat.stands`. */
  stands: string;
  /** What the last piece of work has brought, in a sentence or two. */
  outcome?: string;
  /** What the person has to look at before they rely on it. Done: it is fine. */
  check?: Item[];
  /** Questions that the agents have left open for the person. */
  decide?: Item[];
  /** The work that is ahead of the agents. With a plan these are its steps, also the ones that are done. */
  left: Item[];
  done: Item[];
  decided: Item[];
  /** A new one is being written at this moment. */
  making?: boolean;
  /** Why the last try has failed. What was there before stays. */
  problem?: string;
  /** The last event that it knows about. */
  seq: number;
}

/** What a chat has left behind, counted and not written by a model. */
export interface Traces {
  /** Of the folder it works in. Missing without git. */
  branch?: string;
  /** Those that were made in this chat, the newest first. `seq` is the event. */
  commits: { hash: string; subject: string; at: string; seq: number }[];
  /** How many files that were changed here are in no commit. */
  loose: number;
  /** The last one that was opened from here. */
  pull?: { number: number; url: string };
  /** For how many seconds somebody was at work, without waiting for the person. */
  worked: number;
}

/** A working copy of a project, as git knows it. */
export interface Tree {
  path: string;
  /** Missing when no branch is checked out there. */
  branch?: string;
  /** The folder of the project itself. */
  main: boolean;
  /** Files that are changed or new and in no commit. */
  changed: number;
  /** Commits that the other side does not have, and the other way round. Missing without another side. */
  ahead?: number;
  behind?: number;
  /** The commit at which it stands. */
  head?: string;
  /** The first line of that commit. */
  subject: string;
  at?: string;
  /** git remembers it, but the folder is gone. */
  gone?: boolean;
}

/** A working copy, and what would go with it. */
export interface Worktree extends Tree {
  /** Files that are in no commit, a few of them by name. `changed` counts all. */
  files?: string[];
  /** The first lines of the commits that are only here, the newest first, a few of them. */
  commits?: string[];
  /** How many of those there are: neither on a server nor in the main branch. */
  alone?: number;
  /** They belong to no branch either, so they would go with the copy. */
  adrift?: boolean;
  /** Files and folders that git leaves out and that are nowhere else. A folder ends with a slash. */
  unknown?: string[];
  /** Commits that the main branch does not have, and those of the main branch that are missing here. */
  fromMain?: [ahead: number, behind: number];
  /** Something was done here, and the main branch has all of it. */
  merged?: boolean;
  /** On the disk, in bytes. Missing until it is counted. */
  size?: number;
  /** When somebody has done something there last. */
  touched?: string;
}

/** A branch that lies in no folder. */
export interface FreeBranch {
  name: string;
  /** Its last commit. */
  at: string;
  subject: string;
  merged?: boolean;
  /** It has commits that are only on this Mac. */
  alone?: boolean;
}

/** All working copies of a project, with everything that has to be known before one of them may go. */
export interface Worktrees {
  /** The branch in which everything comes together. */
  main?: string;
  /** The project has a server, so what is only here can be told from what is safe. */
  server: boolean;
  copies: Worktree[];
  branches: FreeBranch[];
  /** The sizes are still being counted. */
  counting?: boolean;
}

/** A project that is not one thing but a folder full of them, like a whole home folder, and what its chats are really about. */
export interface Sorting {
  projectId: string;
  /** Those with the most chats first. */
  places: Nook[];
  /** Chats about several things or about none. `among`: the names of those that they are about, the one with the most work first. */
  stays: { chatId: string; among: string[] }[];
}

/** A thing of its own inside of such a folder. */
export interface Nook {
  path: string;
  name: string;
  /** Missing when it is no project yet. */
  projectId?: string;
  chats: Reason[];
}

/** Why a chat belongs there. Without files the person has named the folder, or commands ran in it. */
export interface Reason {
  chatId: string;
  /** How many files its agents have written there, and how many they have only read. */
  written: number;
  read: number;
  /** The working copy in which all of that was. */
  folder?: string;
}

/** Where a chat is to go: to a project, or to a folder that becomes one. */
export interface Move {
  chatId: string;
  projectId?: string;
  path?: string;
  /** A working copy of that project. */
  folder?: string;
}

/** What has come of it. */
export interface Moves {
  /** Where the chats were that have moved: the same request with these takes it back. */
  back: Move[];
  /** Somebody answers there. They go as soon as that is over. */
  waits: string[];
  stayed: { chatId: string; problem: string }[];
  /** Projects that were made for it. */
  made: string[];
}

/** A task with everything that is written in it. */
export interface TaskText {
  at: string;
  /** Who the person is there. */
  me: string;
  task: Task;
  /** Missing when the account is gone. */
  author?: string;
  createdAt: string;
  /** Markdown, as it was written. */
  body: string;
  /** The oldest first. */
  comments: TaskComment[];
  /** So many are older than these, and have not come. */
  earlier: number;
  /** What a pull request changes. `remarks` stand beside lines of its code. */
  changes?: { files: number; added: number; removed: number; remarks: number };
}

export interface TaskComment {
  id: string;
  author?: string;
  /** A program has written it. */
  bot?: boolean;
  at: string;
  body: string;
  /** What somebody has decided who has looked at a pull request. */
  verdict?: "approved" | "changes";
}

/** Where a task stands on a board of the team, in the words and the colour of that board. */
export interface Stand {
  /** Its id, and the one of the card that stands there for the task. */
  board: string;
  card: string;
  /** Missing when it was put there and nowhere in particular. */
  column?: string;
  color?: string;
}

export interface Board {
  id: string;
  title: string;
  url: string;
}

/** An open issue or a pull request on GitHub, with what lies on the Mac about it. */
export interface Task {
  kind: "issue" | "pull";
  number: number;
  title: string;
  url: string;
  /** `owner/name` */
  repository: string;
  /** The project here whose folder is a copy of that repository. */
  projectId?: string;
  labels: string[];
  assignees: string[];
  /** It is on the person: assigned to them, or a pull request that they have opened. */
  mine?: boolean;
  /** Their review is asked for. */
  asked?: boolean;
  updatedAt: string;
  /** Missing while it is open. */
  over?: "merged" | "closed";
  draft?: boolean;
  /** In the words of GitHub. */
  review?: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED";
  checks?: "good" | "bad" | "going";
  /** Of a pull request. */
  branch?: string;
  /** Numbers of the pull requests of this issue, or of the issues of this pull request. */
  with: number[];
  stands: Stand[];
  /** Paths of working copies. */
  trees: string[];
  /** Ids. */
  chats: string[];
  notes: { path: string; name: string }[];
}

export interface Tasks {
  /** When they have come. */
  at: string;
  /** Why there are none, or none that are newer. */
  problem?: string;
  /** The person can do something about it: `gh` is not there, not signed in, or may not read boards. */
  lacks?: "program" | "login" | "boards";
  /** The command that helps, for a terminal. */
  repair?: string;
  /** No project here is from there, so nobody has to hear about the problem who has not asked for the tasks themselves. */
  quiet?: boolean;
  /** Who the person is there. */
  me?: string;
  /** Those that the tasks stand on. */
  boards: Board[];
  tasks: Task[];
}

/** A board of the team, with its columns and its cards in the order that the team has given them. */
/** One way of a team to look at its board. */
export interface TeamViewName {
  id: string;
  name: string;
}

export interface TeamBoard {
  at: string;
  id: string;
  title: string;
  url?: string;
  /** The ways of the team to look at it, as far as they show columns, and which of them this is. */
  views: TeamViewName[];
  view: string;
  columns: TeamColumn[];
  cards: TeamCard[];
  /** So many more there are than have come. */
  more: number;
}

export interface TeamColumn {
  id: string;
  name: string;
  color?: string;
}

export interface TeamCard {
  /** Of the card, which is not the one of the task. */
  id: string;
  /** The id of its column. Missing for one that was put into none. */
  column?: string;
  /** Missing for words that somebody has put there without making a task of them: those are the `note`. */
  task?: Task;
  note?: string;
}

export interface Note {
  path: string;
  name: string;
  changed: string;
  /** A piece around the words that were looked for, or the beginning. */
  text: string;
  /** Where the words are in `text`: from and to, in UTF-16 units. */
  marks: [number, number][];
}

/** How full a window of a subscription was over time. */
export interface Spent {
  accountId: string;
  /** The one of `LimitWindow`. */
  key: string;
  /** Seconds since 1970 and percent, the oldest first. */
  points: [at: number, percent: number][];
}

// Conversations that were begun in a terminal

/** One of them, as its program keeps it. */
export interface Session {
  provider: Provider;
  accountId: string;
  id: string;
  title: string;
  folder: string;
  /** The project its folder belongs to, also as a working copy. Missing when there is none yet. */
  projectId?: string;
  /** When something was last said. */
  at: string;
  /** It is open in a terminal at this moment. Only Claude Code tells this. */
  live?: "working" | "idle";
  /** It has been opened here already, and goes on in this chat. */
  chatId?: string;
}

export interface Sessions {
  /** The newest first. */
  sessions: Session[];
  /** Who could not be asked, and why. */
  problems: { provider: Provider; accountId: string; problem: string }[];
  offer: Offer;
}

/** What could be added at once, whatever part of it is in the list. */
export interface Offer {
  total: number;
  /** Of them, touched in the last month. */
  month: number;
  /** When something was said in the oldest one. */
  since?: string;
  /** Those that are chats already. */
  here: number;
  /** Projects, and folders that are none yet. Those with the most come first. */
  places: { folder: string; projectId?: string; total: number }[];
}

/** Which of them. Nothing said: all. */
export interface BringWish {
  month?: boolean;
  /** One of `places`. */
  folder?: string;
}

/** They are added in the background, and can be taken back together. */
export interface Bringing {
  id: string;
  stage: "looking" | "working" | "done" | "stopped";
  wish: BringWish;
  total: number;
  added: number;
  /** Of those that were added. */
  archived: number;
  failed: number;
  /** Why, of the last one that failed. */
  problem?: string;
  /** When it was begun, and when it has ended after that. */
  at: string;
  /** The person has read how it has ended. */
  seen: boolean;
}

// Copies of the chats

export interface Copies {
  /** Where the chats themselves are. */
  data: string;
  /** Where the copies go. */
  folder: string;
  /** The person has not chosen another folder. */
  isUsual: boolean;
  /** The newest first. */
  list: OneCopy[];
  /** Files from chats lie once beside all copies: how many bytes that is. */
  files: number;
  doing?: { kind: "copying" } | { kind: "returning"; done: number; total: number };
  /** Why the last one was not made, or nothing came back. */
  problem?: string;
  /** What has come back since the app was started, and when that copy was made. */
  returned?: { at: string; chats: number; ended: string; asksAgain?: boolean };
}

/** Whom the person takes most often for a chat, and with which model. Without an account: it comes from another Mac. */
export type Usual = Pick<Member, "provider" | "model">;

/** What of the person a file can hold. */
export type ProfilePart =
  | "phrases"
  | "roles"
  | "skills"
  | "look"
  | "keys"
  | "chats"
  | "overview"
  | "dictation"
  | "clock"
  | "folders"
  | "allowed";

export interface Profile {
  mirror: Mirror;
  /** What a file would have, and how much of it. */
  parts: Partial<Record<ProfilePart, number>>;
  /** What stays out of any file, because there seems to be a key in it: skills, their files, roles. */
  held?: string[];
  /** The last one that was taken over, for as long as it can be put back. */
  taken?: TakenProfile;
}

/** How the person works, counted from the chats of the last three months. */
export interface Mirror {
  /** What is said most often. */
  phrases: Reply[];
  /** Who hears something more often than the others: `times` out of `of`. */
  asks: { words: string; provider: Provider; times: number; of: number }[];
  /** `id` in the library. */
  skills: { id?: string; name: string; times: number }[];
}

/** What is in a file, before anything of it is taken. */
export interface ProfileInside {
  id: string;
  at: string;
  /** This very Gorynych has made it, and nobody has changed it since. */
  own: boolean;
  items: ProfileItem[];
}

export interface ProfileItem {
  part: ProfilePart;
  /** The name of a setting, of a role, the words of a phrase, the folder of a skill. */
  id: string;
  how: "new" | "same" | "differs";
  /** It opens a door, so nobody says yes to it in passing. */
  careful?: true;
  there: unknown;
  /** What is here instead. */
  here?: unknown;
}

export interface TakenProfile {
  at: string;
  parts: Partial<Record<ProfilePart, number>>;
  /** What has not come, and why. */
  problems?: string[];
}

export interface OneCopy {
  /** Of its file. */
  name: string;
  at: string;
  size: number;
}

export interface InsideCopy {
  at: string;
  chats: number;
  /** Those that are not here, and would come back. */
  missing: number;
}

// The library of skills

/** A skill as it lies on the Mac, with every version it has had. */
export interface Kept {
  id: string;
  name: string;
  /** Agents take it by these words. */
  description: string;
  /** Missing for the person's own ones. */
  projectId?: string;
  /** The same skill often lies in several folders, one for each program. The first is the main one. None when it is gone. */
  places: KeptPlace[];
  /** Some of the places have other files than the main one. */
  apart: boolean;
  changedAt: string;
  /** How many. */
  versions: number;
  files: number;
  /** A skill in one file, as the commands of Claude Code are. Other programs do not read it. */
  command?: boolean;
  /** It was deleted, here or elsewhere. Its versions are still there. */
  gone?: boolean;
}

export interface KeptPlace {
  path: string;
  /** Who reads it there. */
  programs: Provider[];
  same: boolean;
}

export interface Library {
  skills: Kept[];
  /** Missing until the first version is kept. */
  keptSince?: string;
}

export interface KeptVersion {
  id: string;
  at: string;
  /**
   * The person here, somebody outside (an agent, an editor, a terminal), a version that was brought back, or how it was
   * when the library saw it for the first time.
   */
  by: "you" | "outside" | "restore" | "first";
  /** What the person has said about it. For one that was brought back: when that one was made. */
  note?: string;
  /** It is of this copy, that has gone its own way, and not of the main place. */
  place?: string;
  /** In lines. */
  added: number;
  removed: number;
}

export interface OpenedSkill {
  skill: Kept;
  /** The whole of `SKILL.md`. */
  text: string;
  files: KeptFile[];
  /** The id of the newest one: what was shown when the person began to write. */
  version: string;
  /** The newest first. */
  versions: KeptVersion[];
}

export interface KeptFile {
  path: string;
  size: number;
  /** The same for the same content. */
  sum: string;
}

/** One of the files of a skill, to be read. */
export interface SkillPage {
  /** Missing when it is no text. */
  text?: string;
  /** There is more of it than this. */
  cut?: boolean;
}

export interface OldVersion {
  version: KeptVersion;
  text: string;
  /** Against the one before, as `git diff` prints it. */
  changes: string;
}

/** One place where the words were found. */
export interface Hit {
  chatId: string;
  /** The event. Missing when it is the title of the chat that matches. */
  seq?: number;
  /** Who said it. Missing for the person and for a title. */
  memberId?: string;
  at: string;
  /** A piece of the text around the match, in one line. */
  text: string;
  /** Where the words are in `text`: from and to, in UTF-16 units. */
  marks: [number, number][];
}

export interface Found {
  /** The newest first, at most three of one chat, or all of them when one chat was asked about. */
  hits: Hit[];
  /** There are more than were given. */
  more: boolean;
}

/** What GET /api/app says. */
export interface AppFacts {
  version: string;
  /** Only in a window of the app. */
  window?: AppSetup;
  update?: Update;
}

/** A newer version of the app, found on this Mac. Without a problem it is ready to take the place of the running one. */
export interface Update {
  version: string;
  problem?: string;
}

export interface AppSetup {
  /** It opens when the person signs in to the Mac. */
  atLogin: boolean;
  /** macOS shows its notices. Missing while the person has not been asked. */
  notices?: boolean;
  /** The keys that call the companion on the desktop are ours. `false`: another program has them. Missing while nobody wants them. */
  keys?: boolean;
  /** The companion on the desktop has stepped aside, because somebody else sees the screen as well. */
  aside?: boolean;
}

/** What is wanted of the app on the slate that the companion on the desktop holds out (src/slate). `begun`: something was said in that chat. */
export type SlateWish = "close" | "app" | { chat: string } | { begun: string };

export interface FolderList {
  path: string;
  /** The home folder, to find the way back from anywhere. */
  home: string;
  parent?: string;
  folders: { name: string; path: string; git: boolean }[];
}

export interface Refusal {
  code: string;
  problem: string;
  /** For so many seconds the answer will be the same, whatever is asked. Only at the entrance. */
  wait?: number;
}
