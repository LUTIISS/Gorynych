import type { Account, Chat, Login, Project, Repeat, Role } from "@/api/types";
import { waiting } from "@/lib/chats";
import { holdsBack, takesAlong } from "./luggage";
import type { Outgoing } from "./outbox";
import { type Data, emptyData, upsert, withLogin, withoutChat } from "./reduce";
import { createStore, useStore } from "./store";

/** Messages that did not arrive. All others are on the Mac, or on their way there. */
const outbox = takesAlong("outbox", (): Outgoing[] => data.get().outbox.filter(({ status }) => status === "failed"));
holdsBack(() => data.get().outbox.some(({ status }) => status === "waiting" || status === "sending"));

/** Everything the page knows from the Mac. */
export const data = createStore<Data>(outbox ? { ...emptyData, outbox } : emptyData);

export function useData<S>(select: (data: Data) => S): S {
  return useStore(data, select);
}

/** How many chats wait for the person. */
export function useWaitingCount(): number {
  return useData((data) => data.chats.filter((chat) => !chat.deletedAt && waiting(chat).length > 0).length);
}

export function change(update: (current: Data) => Partial<Data>) {
  const current = data.get();
  data.set({ ...current, ...update(current) });
}

// The Mac answers a request and also tells everyone through the stream. Whichever is newer is shown.
export const putChat = (chat: Chat) => change(({ chats }) => ({ chats: upsert(chats, chat) }));
export const putAccount = (account: Account) => change(({ accounts }) => ({ accounts: upsert(accounts, account) }));
export const putLogin = (login: Login) => change(({ logins }) => ({ logins: withLogin(logins, login) }));
export const putProject = (project: Project) =>
  change(({ projects }) => ({ projects: projects.some(({ id }) => id === project.id) ? projects : [...projects, project] }));

export const putRole = (role: Role) =>
  change(({ roles }) => ({
    roles: roles.some(({ id }) => id === role.id) ? roles.map((held) => (held.id === role.id ? role : held)) : [...roles, role],
  }));

export const putRepeat = (repeat: Repeat) =>
  change(({ repeats }) => ({
    repeats: repeats.some(({ id }) => id === repeat.id)
      ? repeats.map((held) => (held.id === repeat.id ? repeat : held))
      : [...repeats, repeat],
  }));

/** At once, without waiting for the stream to say the same. */
export const dropLogin = (loginId: string) =>
  change(({ logins }) => ({ logins: logins.filter(({ id }) => id !== loginId) }));

export const dropProject = (projectId: string) =>
  change(({ projects }) => ({ projects: projects.filter(({ id }) => id !== projectId) }));

export const dropChat = (chatId: string) => data.set(withoutChat(data.get(), chatId));
