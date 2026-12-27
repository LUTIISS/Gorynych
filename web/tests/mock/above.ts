import { randomUUID } from "node:crypto";
import type { ContextFolder, Digest, FreeBranch, GithubDays, Item, Note, Spent, Tasks, TaskText, TeamBoard, TeamCard, Tree, Worktree, Worktrees } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import type { Past } from "./history.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";

const OLD = 10 * 60_000;

const nothing = (): Digest => ({ lately: [], next: [], remember: [] });

/** The same every time: quiet weekends, some weeks away, and the last ones at full speed. */
function aYear(): GithubDays {
  const days = Array.from({ length: 365 }, (_, place) => {
    const then = new Date(Date.now() - (364 - place) * 86_400_000);
    const luck = Math.abs(Math.sin(place * 12.9898) * 43_758.5453) % 1;
    const isAway = (place > 60 && place < 84) || (place > 205 && place < 216);
    const usual = [0, 6].includes(then.getUTCDay()) ? 2 : 7;
    const many = isAway ? 0 : Math.floor(luck * luck * usual * (place > 330 ? 5 : 1.4));
    return { day: then.toISOString().slice(0, 10), many: place > 355 ? Math.max(many, 3) : many };
  });
  days[364] = { ...days[364]!, many: 45 };
  return { me: "you", days, total: days.reduce((sum, { many }) => sum + many, 0), at: new Date().toISOString() };
}

const NO_REMOTE = () => word("У этого проекта нет репозитория на GitHub", "This project has no repository on GitHub");

/**
 * A project from above, as docs/api.md tells it: the overview, the working copies, the tasks of GitHub, the notes and the
 * limits over time. Nobody writes an overview by itself here: a test says when it is there.
 */
export class Above {
  readonly trees: Record<string, Tree[]> = {};
  /** Its commits, for whoever has any. */
  readonly pasts: Record<string, Past> = {};
  /** What is known of a working copy beside that, by its folder: what of it is nowhere else, and how large it is. */
  readonly copies: Record<string, Partial<Worktree>> = {};
  /** Branches that lie in no folder. */
  readonly branches: Record<string, FreeBranch[]> = {};
  /** How long it takes until a folder is gone, in milliseconds. */
  removing = 0;
  readonly tasks: Record<string, Tasks> = {};
  /** What is on the person. Without it that is found among the tasks of the projects, as the real core does it. */
  mine?: Tasks;
  /** What the person has done on GitHub, up to today. */
  days: GithubDays = aYear();
  /** The boards of the team by their ids, with everybody's cards. */
  readonly boards: Record<string, TeamBoard> = {};
  /** What is written in tasks, by their addresses. One that is not mentioned has no description, and nobody has said anything. */
  readonly texts: Record<string, Partial<TaskText>> = {};
  /** The pictures in them, by their addresses on GitHub. */
  readonly pictures: Record<string, Buffer> = {};
  /** The label that a view of a board lets through, by the id of the view. */
  readonly labels: Record<string, string> = {};
  readonly notes: Record<string, Note[]> = {};
  /** How the folders with context are, by path. One that is not mentioned is there and has a few notes. */
  readonly folders: Record<string, Partial<ContextFolder>> = {};
  spent: Spent[] = [];
  /** What happens when a new overview is asked for. By default nobody writes it until the test says so. */
  onMake: (projectId: string) => void = () => {};
  private readonly digests: Record<string, Digest> = {};
  private readonly making = new Set<string>();
  /** The last event that each overview knows about. */
  private readonly knows = new Map<string, number>();
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  // What happens on the Mac

  digest(projectId: string): Digest {
    const digest = { ...nothing(), ...this.digests[projectId] };
    return this.making.has(projectId) ? { ...digest, making: true, problem: undefined } : digest;
  }

  /** Is there from the beginning, or is changed on another device. */
  put(projectId: string, digest: Partial<Digest>) {
    this.digests[projectId] = { ...nothing(), ...this.digests[projectId], ...digest };
    if (digest.at) this.knows.set(projectId, this.core.lastSeq);
    this.tell(projectId);
  }

  /** The model has answered. The lines the person has written and not ticked stay as they are. */
  written(projectId: string, digest: Partial<Digest>) {
    const { next, remember } = this.digest(projectId);
    const own = (items: Item[]) => items.filter(({ byHand, done }) => byHand && !done);
    this.making.delete(projectId);
    this.knows.set(projectId, this.core.lastSeq);
    this.put(projectId, {
      at: new Date().toISOString(),
      problem: undefined,
      ...digest,
      next: [...own(next), ...(digest.next ?? [])],
      remember: [...own(remember), ...(digest.remember ?? [])],
    });
  }

  /** The model has not answered. What was there before stays. */
  notWritten(projectId: string, problem: string) {
    this.making.delete(projectId);
    this.put(projectId, { problem });
  }

  private read(address: string): TaskText {
    const lists = [this.mine, ...Object.values(this.tasks)].flatMap((one) => one?.tasks ?? []);
    const all = [...lists, ...Object.values(this.boards).flatMap(({ cards }) => cards.flatMap(({ task }) => task ?? []))];
    // GitHub leads from an issue to the pull request with that number, and so does the Mac.
    const place = address.replace(/\/(issues|pull)\//, " ");
    const task = all.find((one) => one.url.replace(/\/(issues|pull)\//, " ") === place);
    if (!task) throw new Refusal(word("Этой задачи больше нет, или она тебе не видна", "This task is gone, or you cannot see it"));
    const changes = task.kind === "pull" ? { files: 3, added: 82, removed: 64, remarks: 0 } : undefined;
    const at = new Date().toISOString();
    return { at, me: "me", task, author: "masha", createdAt: task.updatedAt, body: "", comments: [], earlier: 0, changes, ...this.texts[task.url] };
  }

  private tell(projectId: string) {
    this.core.push({ type: "digest", projectId, digest: this.digest(projectId) });
  }

  // Requests

  /** Undefined when the request is about something else. */
  answer(request: string, id: string, url: URL, body: any): unknown {
    switch (request) {
      case "GET projects/:id/digest":
        return this.digest(id);
      case "POST projects/:id/digest":
        return this.make(id, body?.ifOld === true);
      case "PATCH projects/:id/digest":
        return this.change(id, body);
      case "GET projects/:id/trees":
        return this.trees[id] ?? [];
      case "POST projects/:id/trees":
        return this.addTree(id, body.branch);
      case "GET projects/:id/history":
        return this.pasts[id]?.answer(url) ?? { commits: [], more: false, others: 0 };
      case "GET projects/:id/worktrees":
        return this.worktreesOf(id);
      case "DELETE projects/:id/trees":
        return this.dropTree(id, url.searchParams.get("path") ?? "", body?.lose ?? []);
      case "GET projects/:id/tasks":
        return this.tasks[id] ?? { at: new Date().toISOString(), problem: NO_REMOTE(), boards: [], tasks: [] };
      case "GET github/:id":
        return id === "days" ? this.days : undefined;
      case "GET tasks": {
        const all = Object.values(this.tasks);
        const tasks = all.flatMap((one) => one.tasks).filter(({ mine, asked }) => mine || asked);
        return this.mine ?? { at: new Date().toISOString(), me: "me", boards: all.flatMap(({ boards }) => boards), tasks };
      }
      case "GET tasks/:id":
        return id === "text" ? this.read(url.searchParams.get("url") ?? "") : undefined;
      case "PUT tasks/:id": {
        const lists = [this.mine, ...Object.values(this.tasks)].flatMap((one) => one?.tasks ?? []);
        const all = [...lists, ...Object.values(this.boards).flatMap(({ cards }) => cards.flatMap(({ task }) => task ?? []))];
        for (const task of new Set(all.filter((one) => one.url === body.url))) {
          task.assignees = [...task.assignees.filter((login) => login !== "me"), ...(body.mine ? ["me"] : [])];
          task.mine = body.mine;
        }
        return {};
      }
      case "GET boards/:id": {
        const board = this.boards[id];
        if (!board) throw new Refusal(word("Этой доски больше нет, или она тебе не видна", "This board is gone, or you cannot see it"));
        const view = board.views.find((one) => one.id === url.searchParams.get("view"))?.id ?? board.view;
        const isWanted = ({ task }: TeamCard) => url.searchParams.get("all") === "true" || Boolean(task?.mine || task?.asked);
        const passes = ({ task }: TeamCard) => !this.labels[view] || Boolean(task?.labels.includes(this.labels[view]));
        return { ...board, view, cards: board.cards.filter((card) => isWanted(card) && passes(card)) };
      }
      case "PATCH boards/:id/cards": {
        const card = this.boards[id]?.cards.find((one) => one.id === decodeURIComponent(url.pathname.split("/").at(-1)!));
        if (!card) throw new Refusal(word("Этой доски больше нет, или она тебе не видна", "This board is gone, or you cannot see it"));
        card.column = body.column ?? undefined;
        return {};
      }
      case "GET projects/:id/notes":
        return this.find(id, url.searchParams.get("q") ?? "");
      case "PUT projects/:id/sources": {
        const project = this.core.state.projects.find((one) => one.id === id);
        if (!project) throw new Refusal(word("Такого проекта нет", "There is no such project"));
        const list = (paths: string[]) => (paths.length > 0 ? paths : undefined);
        if (body.paths) project.sources = list(body.paths);
        if (body.unwanted) project.unwanted = list(body.unwanted);
        this.core.push({ type: "projects", projects: this.core.state.projects });
        return {};
      }
      case "PUT sources":
        this.core.state.sources = body.paths;
        this.core.push({ type: "sources", sources: body.paths });
        return {};
      case "GET context":
        return this.context(url.searchParams.get("project"));
      case "POST projects/:id/notes":
      case "POST projects/:id/reveal":
        if (!this.core.app) throw new Refusal(word("Это можно только в окне приложения на самом Mac", "This can only be done in the window of the app on the Mac itself"));
        return {};
      case "GET limits": {
        const since = Date.now() / 1000 - Number(url.searchParams.get("days") ?? 7) * 86_400;
        const seen = this.spent.map((one) => ({ ...one, points: one.points.filter(([at]) => at >= since) }));
        return seen.filter(({ points }) => points.length > 0);
      }
      default:
        return undefined;
    }
  }

  private context(projectId: string | null): ContextFolder[] {
    const { projects, sources } = this.core.state;
    const own = projects.filter(({ id }) => projectId === null || id === projectId).flatMap(({ sources = [] }) => sources);
    const changed = new Date(Date.now() - 3 * 3_600_000).toISOString();
    return [...new Set([...own, ...sources])].map((path) => ({ path, access: "there", notes: 12, changed, ...this.folders[path] }));
  }

  private make(projectId: string, ifOld: boolean): Digest {
    const { at } = this.digest(projectId);
    const chats = this.core.state.chats.filter((chat) => chat.projectId === projectId).map(({ id }) => id);
    const last = this.core.events.findLast(({ chatId }) => chats.includes(chatId))?.seq ?? 0;
    // Also when there was none before: the real one begins to write then, too.
    const isWorth = last > (this.knows.get(projectId) ?? 0) && Date.now() - Date.parse(at ?? "1970-01-01") > OLD;
    if (!this.making.has(projectId) && (!ifOld || isWorth)) {
      this.making.add(projectId);
      this.tell(projectId);
      this.onMake(projectId);
    }
    return this.digest(projectId);
  }

  private change(projectId: string, change: any): Digest {
    const digest = structuredClone({ ...nothing(), ...this.digests[projectId] });
    const lists = [digest.next, digest.remember];
    const known = lists.flat().find(({ id }) => id === change.id);
    if (change.do === "add") {
      if (!change.text.trim()) throw new Refusal(word("Напиши, о чём не забыть", "Write what not to forget"));
      const list: Item[] = change.list === "next" ? digest.next : digest.remember;
      list.push({ id: randomUUID(), text: change.text.trim(), done: false, byHand: true });
    }
    if (change.do === "change") {
      if (!known) throw new Refusal(word("Этой строки больше нет", "This line is gone"));
      if (change.text?.trim()) Object.assign(known, { text: change.text.trim(), byHand: true });
      known.done = change.done ?? known.done;
    }
    if (change.do === "drop") {
      digest.next = digest.next.filter(({ id }) => id !== change.id);
      digest.remember = digest.remember.filter(({ id }) => id !== change.id);
    }
    this.digests[projectId] = digest;
    this.tell(projectId);
    // Not a word about a new one that is being written meanwhile, as in the real core.
    return digest;
  }

  private addTree(projectId: string, branch: string): Tree {
    if (!/^[\w./-]+$/.test(branch)) throw new Refusal(word("Так ветку назвать нельзя", "A branch cannot have this name"));
    const project = this.core.state.projects.find(({ id }) => id === projectId)!;
    const known = this.trees[projectId] ?? [];
    if (known.length === 0) throw new Refusal(word("Это не репозиторий git", "That is not a git repository"));
    if (known.some((tree) => tree.branch === branch)) throw new Refusal(word(`Ветка ${branch} уже открыта в другой копии`, `The branch ${branch} is open in another copy already`));
    const tree: Tree = {
      path: `${project.path}-trees/${branch.replaceAll("/", "-")}`,
      branch,
      main: false,
      changed: 0,
      subject: known[0]!.subject,
      at: known[0]!.at,
    };
    this.trees[projectId] = [...known, tree];
    this.branches[projectId] = (this.branches[projectId] ?? []).filter(({ name }) => name !== branch);
    this.copies[tree.path] = { touched: new Date().toISOString(), size: 41_000_000, fromMain: [0, 0] };
    return tree;
  }

  private worktreesOf(projectId: string): Worktrees {
    const some = ({ changed }: Tree) => (changed > 0 ? { files: Array.from({ length: Math.min(12, changed) }, (_, at) => `src/part-${at + 1}.ts`) } : {});
    const copies = (this.trees[projectId] ?? []).map((tree): Worktree => ({ ...some(tree), ...tree, ...this.copies[tree.path] }));
    const counting = copies.some(({ gone, size }) => !gone && size === undefined);
    return { main: copies[0]?.branch, server: true, copies, branches: this.branches[projectId] ?? [], ...(counting && { counting }) };
  }

  private async dropTree(projectId: string, path: string, lose: readonly string[]) {
    const tree = this.trees[projectId]?.find((one) => one.path === path);
    if (!tree || tree.main) throw new Refusal(word("Такой рабочей копии нет", "There is no such working copy"));
    const isBusy = this.core.state.chats.some(
      ({ folder, members }) => folder === path && members.some(({ state }) => state !== "idle"),
    );
    if (isBusy) throw new Refusal(word("В этой рабочей копии сейчас отвечает агент", "An agent is answering in this working copy right now"));
    if (tree.changed > 0) {
      throw new Refusal(word("В ней есть изменения, которых нет ни в одном коммите. Сначала сохрани или убери их", "It has changes that are in no commit. Save or remove them first"));
    }
    const unseen = (this.copies[path]?.unknown ?? []).filter((way) => !lose.includes(way));
    if (unseen.length > 0) {
      throw new Refusal(word(`Вместе с ней пропало бы то, чего больше нигде нет: ${unseen.join(", ")}`, `This would be lost with it and is nowhere else: ${unseen.join(", ")}`));
    }
    await new Promise((done) => setTimeout(done, this.removing));
    this.trees[projectId] = this.trees[projectId]!.filter((one) => one !== tree);
    if (tree.branch) {
      const free: FreeBranch = { name: tree.branch, at: tree.at ?? new Date().toISOString(), subject: tree.subject };
      this.branches[projectId] = [free, ...(this.branches[projectId] ?? [])];
    }
    for (const chat of this.core.state.chats.filter(({ folder }) => folder === path)) {
      chat.folder = undefined;
      this.core.pushChat(chat.id);
    }
    return {};
  }

  /** Written apart from the page's own way to compare words, so that a mistake there is not repeated here. */
  private find(projectId: string, asked: string): Note[] {
    const plain = (text: string) => text.toLowerCase().replaceAll("ё", "е");
    const words = plain(asked).split(/\s+/).filter(Boolean);
    const all = this.notes[projectId] ?? [];
    return all.flatMap((note) => {
      if (!words.every((word) => plain(`${note.name} ${note.text}`).includes(word))) return [];
      const marks = words
        .map((word): [number, number] => [plain(note.text).indexOf(word), plain(note.text).indexOf(word) + word.length])
        .filter(([at]) => at !== -1)
        .sort((a, b) => a[0] - b[0]);
      return [{ ...note, marks }];
    });
  }
}
