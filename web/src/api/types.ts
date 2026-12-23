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

/** What a member may do without asking. "program" leaves it to the settings of the program itself. */
export type Mode = "program" | "ask" | "edits" | "auto" | "plan";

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
  members: Member[];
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
  | { kind: "ask_done"; id: string; allowed: boolean; answers?: Record<string, string[]>; withdrawn?: boolean }
  | { kind: "turn"; status: "done" | "stopped" | "failed"; problem?: string }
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

export interface State {
  accounts: Account[];
  projects: Project[];
  chats: Chat[];
  logins: Login[];
}

export type Push =
  | { type: "snapshot"; state: State; live: Live[]; lastSeq: number }
  | { type: "event"; event: ChatEvent }
  | { type: "live"; chatId: string; memberId: string; block: number; at: number; text: string }
  | { type: "live_tool"; chatId: string; memberId: string; tool: Live["tool"] | null }
  | { type: "chat"; chat: Chat }
  | { type: "account"; account: Account }
  | { type: "account_gone"; id: string }
  | { type: "projects"; projects: Project[] }
  | { type: "login"; login: Login };

export interface NewMember {
  accountId: string;
  model?: string;
  mode?: Mode;
}

export interface FolderList {
  path: string;
  parent?: string;
  folders: { name: string; path: string; git: boolean }[];
}

export interface Refusal {
  code: string;
  problem: string;
}
