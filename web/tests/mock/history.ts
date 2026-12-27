import { createHash } from "node:crypto";
import type { History, HistoryChanges, HistoryFile, HistoryName, HistoryStep } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";
import { earlier } from "./world.ts";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** The same commit has the same number in every test. */
export const numberOf = (name: string) => createHash("sha1").update(name).digest("hex");

interface Told extends Partial<Omit<HistoryStep, "names">> {
  body?: string;
  files?: HistoryFile[];
  names?: string[];
}

const kinds: Record<string, HistoryName["kind"]> = { b: "branch", r: "remote", t: "tag" };
/** `b:main` is a branch, `r:origin/main` the same on the server, `t:v1` a tag. */
const named = (said: string): HistoryName => ({ kind: kinds[said.charAt(0)]!, name: said.slice(2) });

/** What git would say about a project (crates/core/src/history.rs): its commits, and of each what it has changed. */
export class Past {
  readonly steps: HistoryStep[] = [];
  readonly changes: Record<string, HistoryChanges> = {};
  /** Those that only a server has. They are seen when all branches are asked for. */
  readonly elsewhere = new Set<string>();
  /** What git writes about one file, by the commit and the path. Whatever is not here is made up. */
  readonly written: Record<string, string> = {};
  trunk = "main";

  /** The next older one. `hours` ago, after `parents`, which are named by their first words as well. */
  put(name: string, hours: number, subject: string, parents: string[], { names = [], body, files, ...more }: Told = {}) {
    const hash = numberOf(name);
    this.steps.push({ hash, parents: parents.map(numberOf), subject, who: "You", mine: true, at: earlier(hours * HOUR), names: names.map(named), ...more });
    this.changes[hash] = { body, files: files ?? [{ path: "web/src/index.css", added: 4, removed: 2 }] };
    return this;
  }

  answer(url: URL): unknown {
    const [, , , , , hash, change] = url.pathname.split("/");
    if (!hash) return this.told(Number(url.searchParams.get("most") ?? 100), url.searchParams.get("everybody") === "true");
    const step = this.steps.find((one) => one.hash === hash);
    if (!step) throw new Refusal(word("Такого коммита нет", "There is no such commit"));
    if (change) return { change: this.changeOf(hash, url.searchParams.get("path") ?? "") };
    // Nobody would find there what was not pushed.
    const address = step.alone ? undefined : `https://github.com/example/gorynych/commit/${hash}`;
    return { ...this.changes[hash], url: address };
  }

  private told(most: number, everybody: boolean): History {
    const seen = this.steps.filter(({ hash }) => everybody || !this.elsewhere.has(hash));
    const ends = this.steps.filter(({ hash, names = [] }) => this.elsewhere.has(hash) && names.length > 0);
    const isTip = ({ names = [] }: HistoryStep) => names.some(({ kind, name }) => kind === "branch" && name === this.trunk);
    return { commits: seen.slice(0, most), more: seen.length > most, trunk: this.trunk, tip: this.steps.find(isTip)?.hash, others: everybody ? 0 : ends.length };
  }

  private changeOf(hash: string, path: string): string {
    const known = this.written[`${hash} ${path}`];
    if (known) return known;
    const file = this.changes[hash]!.files.find((one) => one.path === path);
    if (!file) throw new Refusal(word("В этом коммите такого файла нет", "This commit has no such file"));
    const head = `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n`;
    if (file.added === undefined) return `diff --git a/${path} b/${path}\nBinary files a/${path} and b/${path} differ\n`;
    const line = (sign: string, place: number) => `${sign}  --step-${place}: ${place * 4}px;`;
    const removed = Array.from({ length: file.removed! }, (_, place) => line("-", place + 1));
    const added = Array.from({ length: file.added }, (_, place) => line("+", place + 2));
    return `${head}@@ -1,${removed.length + 2} +1,${added.length + 2} @@\n :root {\n${[...removed, ...added].join("\n")}\n }\n`;
  }
}

const tabs = `diff --git a/web/src/shell/limits-panel.tsx b/web/src/shell/limits-panel.tsx
--- a/web/src/shell/limits-panel.tsx
+++ b/web/src/shell/limits-panel.tsx
@@ -44,9 +44,8 @@ export function LimitTabs({ accounts, value }: Props) {
   return (
     <div role="tablist" className="relative flex">
-      <motion.span layoutId="tab" className="absolute inset-0 rounded-lg bg-selected" />
       {accounts.map((account) => (
-        <Tab key={account.id} account={account} />
+        <Tab key={account.id} account={account} isChosen={account.id === value} />
       ))}
     </div>
   );
@@ -61,3 +60,6 @@ function Tab({ account }: TabProps) {
-  return <button role="tab">{account.name}</button>;
+  return (
+    <button role="tab" className="rounded-lg aria-selected:bg-selected">
+      {account.name}
+    </button>
+  );
 }
`;

/**
 * Three weeks of the first project: the main branch, two copies in work, branches that have come back into it, one that somebody else
 * has on the server, and versions. The chats and the members are those of `world.ts`.
 */
export function somePast({ state }: MockCore): Past {
  const past = new Past();
  const by = (chatId: string, provider: string) => {
    const member = state.chats.find(({ id }) => id === chatId)?.members.find((one) => one.provider === provider);
    return { chatId, memberId: member?.id };
  };
  const css = (added: number, removed: number): HistoryFile => ({ path: "web/src/index.css", added, removed });
  past
    .put("order", 0.85, word("Самый заполненный аккаунт стоит первым", "The fullest account comes first"), ["own tabs"], {
      ...by("order", "codex"),
      names: ["b:main"],
      alone: true,
      files: [{ path: "web/src/shell/limits-panel.tsx", added: 18, removed: 7 }, { path: "web/src/lib/limits.test.ts", added: 26, removed: 0 }],
    })
    .put("carries", 3, word("Подложку держит сама вкладка", "The tab itself carries the highlight"), ["safari test"], {
      ...by("safari", "claude"),
      names: ["b:limits-tabs", "r:origin/limits-tabs"],
      body: word("Safari растягивал общую подложку на всю страницу: вкладки стояли в прокрутке.\nТеперь у каждой вкладки фон свой, и двигать между ними нечего.", "Safari stretched the shared highlight over the whole page: the tabs were inside a scroller.\nNow each tab has a background of its own, and nothing has to move between them."),
      files: [{ path: "web/src/shell/limits-panel.tsx", added: 7, removed: 3 }, css(0, 12), { path: "web/tests/e2e/limits.spec.ts", added: 31, removed: 2 }],
    })
    .put("own tabs", 5, word("У каждого аккаунта своя вкладка", "Each account has a tab of its own"), ["merge width"], { ...by("order", "claude"), alone: true })
    .put("masha board", 22, word("Карточки двигаются пальцем", "Cards can be moved with a finger"), ["merge width"], { who: "Masha", mine: undefined, names: ["r:origin/board"] })
    .put("safari test", 23, word("Проверка, которая ловит растянутую подложку", "A test that catches the stretched highlight"), ["merge width"], { ...by("safari", "codex") })
    .put("merge width", 26, "Merge branch 'sidebar-width'", ["hints", "width"], { names: ["r:origin/main"], files: [{ path: "web/src/shell/sidebar.tsx", added: 41, removed: 9 }] })
    .put("width", 28, word("Ширина списка запоминается", "The width of the list is remembered"), ["menu bar"], { ...by("order", "claude"), files: [{ path: "web/src/shell/sidebar.tsx", added: 41, removed: 9 }] })
    .put("hints", 30, word("Подсказки клавиш видно в обеих темах", "Shortcut hints can be seen in both themes"), ["menu bar"], { who: "Masha", mine: undefined })
    .put("turn", 48, word("Поворот iPad не дёргает страницу", "The page does not jump when the iPad rotates"), ["height"], { names: ["b:ipad-turn"], alone: true, files: [{ path: "web/src/lib/viewport.ts", added: 22, removed: 14 }, css(3, 1)] })
    .put("height", 50, word("Высота считается один раз", "The height is counted once"), ["menu bar"], { alone: true, files: [{ path: "web/src/lib/viewport.ts", added: 9, removed: 21 }] })
    .put("menu bar", 54, word("Значок в строке меню показывает, кто работает", "The menu bar icon shows who is working"), ["version"], { files: [{ path: "apps/mac/icons/menu.png" }, { path: "apps/mac/src/tray.rs", added: 64, removed: 5 }] })
    .put("version", 98, word("Версия 0.2.0", "Version 0.2.0"), ["merge pdf"], { names: ["t:v0.2.0"], files: [{ path: "Cargo.toml", added: 1, removed: 1 }] })
    .put("merge pdf", 100, "Merge pull request #21 from example/export-pdf", ["quiet", "pdf page"], { files: [{ path: "crates/core/src/pdf.rs", added: 212, removed: 0 }] })
    .put("pdf page", 101, word("Таблица переходит на следующую страницу", "The table continues on the next page"), ["pdf"], { files: [{ path: "crates/core/src/pdf.rs", added: 48, removed: 17 }] })
    .put("quiet", 122, word("Без звонка, когда окно открыто", "No sound while the window is open"), ["login"])
    .put("pdf", 124, word("Отчёт сохраняется в PDF", "A report can be saved as PDF"), ["login"], { files: [{ path: "crates/core/src/pdf.rs", added: 181, removed: 0 }] })
    .put("login", 170, word("Вход помнит устройство", "The login remembers the device"), ["first"])
    .put("first", 340, word("Начало", "The beginning"), [], { files: [{ path: "README.md", added: 12, removed: 0 }] });
  past.elsewhere.add(numberOf("masha board"));
  past.written[`${numberOf("carries")} web/src/shell/limits-panel.tsx`] = tabs;
  return past;
}

/** A history that nobody has begun to branch, longer than what comes at first. */
export function longPast(many = 240): Past {
  const past = new Past();
  for (let place = 0; place < many; place += 1) {
    const older = place + 1 < many ? [`long ${place + 1}`] : [];
    past.put(`long ${place}`, 5 + (place * DAY) / HOUR / 3, word(`Шаг ${many - place}`, `Step ${many - place}`), older, { names: place === 0 ? ["b:main", "r:origin/main"] : [] });
  }
  return past;
}
