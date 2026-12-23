import { request } from "@/api/request";
import type {
  Account,
  Chat,
  ChatEvent,
  Device,
  FolderList,
  Login,
  Member,
  Mode,
  NewMember,
  Project,
  Provider,
} from "@/api/types";

/** Ids may contain a slash, as in "claude/own". */
const id = encodeURIComponent;

export const hello = (timeout?: number) => request<{ connected: boolean }>("GET", "/api/hello", { timeout });

export const pair = (code: string, name: string) => request("POST", "/api/pair", { body: { code, name } });

export const readEvents = (chatId: string, limit: number, before?: number) =>
  request<{ events: ChatEvent[]; more: boolean }>(
    "GET",
    `/api/chats/${id(chatId)}/events?limit=${limit}${before === undefined ? "" : `&before=${before}`}`,
  );

export interface NewChat {
  key: string;
  projectId: string;
  members: NewMember[];
  text?: string;
}
export const createChat = (chat: NewChat) => request<Chat>("POST", "/api/chats", { body: chat });

export const changeChat = (chatId: string, change: { title?: string; archived?: boolean }) =>
  request<Chat>("PATCH", `/api/chats/${id(chatId)}`, { body: change });

export const say = (chatId: string, message: { key: string; text: string; to: string[] }) =>
  request<{ seq: number }>("POST", `/api/chats/${id(chatId)}/messages`, { body: message });

export const addMember = (chatId: string, member: NewMember) =>
  request<Member>("POST", `/api/chats/${id(chatId)}/members`, { body: member });

export const changeMember = (memberId: string, change: { model?: string; mode?: Mode }) =>
  request<Member>("PATCH", `/api/members/${id(memberId)}`, { body: change });

export const removeMember = (memberId: string) => request("DELETE", `/api/members/${id(memberId)}`);

export const stopMember = (memberId: string) => request("POST", `/api/members/${id(memberId)}/stop`);

export interface AskAnswer {
  allow: boolean;
  note?: string;
  answers?: Record<string, string[]>;
}
export const answerAsk = (askId: string, answer: AskAnswer) =>
  request("POST", `/api/asks/${id(askId)}`, { body: answer });

export const readFolders = (path?: string) =>
  request<FolderList>("GET", path === undefined ? "/api/folders" : `/api/folders?path=${id(path)}`);

export const addProject = (path: string) => request<Project>("POST", "/api/projects", { body: { path } });

export const removeProject = (projectId: string) => request("DELETE", `/api/projects/${id(projectId)}`);

export const addAccount = (provider: Provider, name: string) =>
  request<Account>("POST", "/api/accounts", { body: { provider, name } });

export const removeAccount = (accountId: string) => request("DELETE", `/api/accounts/${id(accountId)}`);

export const refreshAccount = (accountId: string) => request("POST", `/api/accounts/${id(accountId)}/refresh`);

export const startLogin = (accountId: string) => request<Login>("POST", `/api/accounts/${id(accountId)}/login`);

export const sendLoginCode = (loginId: string, code: string) =>
  request<Login>("POST", `/api/logins/${id(loginId)}/code`, { body: { code } });

export const cancelLogin = (loginId: string) => request("DELETE", `/api/logins/${id(loginId)}`);

export const readDevices = () => request<Device[]>("GET", "/api/devices");

export interface DeviceLink {
  url: string;
  expiresAt: string;
}
export const createDeviceLink = () => request<DeviceLink>("POST", "/api/devices/link");

export const removeDevice = (deviceId: string) => request("DELETE", `/api/devices/${id(deviceId)}`);
