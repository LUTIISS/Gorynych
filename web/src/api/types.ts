// The contract with the core. See docs/api.md. Keep in step with apps/server/src/api.rs.

export type Provider = "claude" | "codex" | "antigravity";

export interface Model {
  id: string;
  name: string;
  hint?: string;
}

export interface LimitWindow {
  /** Stable within an account, e.g. "five_hour". */
  key: string;
  /** Russian, ready to show: "5 часов", "Неделя". */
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
}

export interface Project {
  id: string;
  name: string;
  path: string;
}

/** What a member may do without asking, see docs/api.md. "program" leaves it to the settings of the program itself. */
export type Mode = "program" | "ask" | "edits" | "auto" | "full" | "plan";

export type MemberState = "idle" | "starting" | "working" | "waiting";

export interface Member {
  id: string;
  chatId: string;
  accountId: string;
  provider: Provider;
  accountName: string;
  model?: string;
  mode: Mode;
  /** "waiting" means it has asked the person something. */
  state: MemberState;
  /** Messages that wait until it is free. */
  queued: number;
  /** The mode or the model was changed in the middle of an answer, and the program takes it only for the next one. */
  later?: boolean;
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
  members: Member[];
  /** Those who have left. What they said stays, and needs a name. */
  former?: Former[];
  /** An answer has ended or something is being asked, and the person has not looked yet. */
  unread: boolean;
  /** How the last answer has ended. */
  outcome?: TurnStatus;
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

export type EventBody =
  | { kind: "user"; text: string; to: string[] }
  | { kind: "answer"; text: string }
  | { kind: "tool"; id: string; name: string; title: string; detail?: string; failed: boolean }
  | { kind: "ask"; id: string; tool: string; title: string; detail: string; questions?: Question[] }
  | {
      kind: "ask_done";
      id: string;
      allowed: boolean;
      answers?: Record<string, string[]>;
      withdrawn?: boolean;
      /** The mode said yes, not the person. */
      auto?: boolean;
    }
  | { kind: "turn"; status: TurnStatus; problem?: string }
  | { kind: "note"; text: string };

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
  tool?: { id: string; name: string; title: string };
}

export interface Device {
  id: string;
  name: string;
  createdAt: string;
  seenAt: string;
  current: boolean;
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
  /** How much of the model has come, 0 to 100, while it is being fetched. */
  fetched?: number;
  problem?: string;
  /** How much there is to fetch, in bytes. */
  size: number;
}

export interface State {
  accounts: Account[];
  projects: Project[];
  chats: Chat[];
  logins: Login[];
  settings: Settings;
  voice: Voice;
}

export type Push =
  | { type: "snapshot"; state: State; live: Live[]; lastSeq: number }
  | { type: "event"; event: ChatEvent }
  | { type: "live"; chatId: string; memberId: string; block: number; at: number; text: string }
  | { type: "live_tool"; chatId: string; memberId: string; tool: Live["tool"] | null }
  | { type: "chat"; chat: Chat }
  /** Erased for good. */
  | { type: "chat_gone"; id: string }
  | { type: "account"; account: Account }
  | { type: "account_gone"; id: string }
  | { type: "projects"; projects: Project[] }
  | { type: "login"; login: Login }
  /** Called off by the person, maybe on another device. */
  | { type: "login_gone"; id: string }
  /** All of them, after a change. */
  | { type: "settings"; settings: Settings }
  | { type: "voice"; voice: Voice }
  /** One has come or gone: `GET /api/devices` has the new list. */
  | { type: "devices" }
  | { type: "update"; update: Update };

export interface NewMember {
  accountId: string;
  model?: string;
  mode?: Mode;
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
  /** The newest first, at most three of one chat. */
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
}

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
}
