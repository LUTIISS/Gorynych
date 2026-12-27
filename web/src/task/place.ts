/** Which task an address on the web leads to (`place_of` in crates/core/src/github.rs). */
export interface TaskPlace {
  host: string;
  /** `owner/name` */
  repository: string;
  number: number;
}

const ADDRESS = /^https:\/\/([\w.-]+)\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/(\d{1,9})(?:[/?#].*)?$/;

export function taskAt(url: string | undefined): TaskPlace | undefined {
  const [, host, repository, number] = ADDRESS.exec(url ?? "") ?? [];
  return host && repository && number ? { host, repository, number: Number(number) } : undefined;
}

/**
 * Whether a link in a text leads to a task that is read here as well: on the same GitHub, and to the task itself or to something
 * that was said about it. Its changes, its checks and the remarks in its code are looked at there.
 */
export const isReadHere = (href: string | undefined, repository: string): href is string =>
  taskAt(href) !== undefined && href!.startsWith(`${new URL(repository).origin}/`) && /\/\d+\/?(#issuecomment-\d+)?$/.test(href!);

/** The first task that somebody's own words lead to. A pull request is work already, and is only looked at. */
export const firstTaskIn = (words: string) => /https:\/\/[\w.-]+\/[\w.-]+\/[\w.-]+\/issues\/\d{1,9}(?![\w-])/.exec(words)?.[0];

/** The same, also for a pull request. */
export const taskAddressIn = (words: string) => /https:\/\/[\w.-]+\/[\w.-]+\/[\w.-]+\/(?:issues|pull)\/\d{1,9}(?![\w-])/.exec(words)?.[0];

/** In the address of this page it stands without what all of them begin with. */
export const subjectOf = (url: string) => url.replace(/^https:\/\//, "");
export const urlOf = (subject: string) => `https://${subject}`;
