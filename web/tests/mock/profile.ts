import { randomUUID } from "node:crypto";
import type { Profile, ProfileInside, ProfileItem, ProfilePart, Settings, TakenProfile } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { Refusal } from "./refusal.ts";
import { earlier } from "./world.ts";

const DAY = 24 * 60 * 60_000;

const item = (part: ProfilePart, id: string, there: unknown, more: Partial<ProfileItem> = {}): ProfileItem => ({ part, id, how: "new", there, ...more });

/** What somebody has who has worked for a few months. */
export const mirror = (): Profile["mirror"] => ({
  phrases: [
    { words: word("Запушь", "Push it"), by: "said", times: 34, sign: "changes" },
    { words: word("Проверь на телефоне", "Check it on a phone"), by: "said", times: 21, sign: "changes" },
    { words: word("Дальше", "Go on"), by: "said", times: 17 },
    { words: word("Прогони тесты", "Run the tests"), by: "said", times: 9 },
  ],
  asks: [{ words: word("Проверь на телефоне", "Check it on a phone"), provider: "codex", times: 16, of: 21 }],
  skills: [
    { id: "yours:code-review", name: "code-review", times: 23 },
    { name: "frontend-design", times: 8 },
  ],
});

/** A file from another Mac, with something of every kind. */
export const inside = (): ProfileInside => ({
  id: randomUUID(),
  at: earlier(5 * DAY),
  own: false,
  items: [
    item("phrases", word("Запушь", "Push it"), { own: true }),
    item("phrases", word("Проверь на телефоне", "Check it on a phone"), { sign: "changes" }),
    item("phrases", word("Дальше", "Go on"), { sign: null }, { how: "same" }),
    item("phrases", " never", { count: 2 }),
    item(
      "roles",
      word("Редактор", "Editor"),
      { name: word("Редактор", "Editor"), words: word("Правь тексты, смысла не трогай.", "Edit the words and leave the sense."), mode: "edits" },
      { careful: true },
    ),
    item(
      "roles",
      word("Дизайнер", "Designer"),
      { name: word("Дизайнер", "Designer"), words: word("Отвечай за отступы.", "Mind the gaps."), unseen: true },
      { careful: true, how: "differs" },
    ),
    item("look", "theme", "dark"),
    item("look", "text", "large", { how: "differs", here: "small" }),
    item("keys", "keys", { search: "mod+KeyP" }),
    item("clock", word("Что нового за ночь?", "What happened overnight?"), { kind: "at", time: "09:30", days: [1, 2, 3, 4, 5] }),
    item(
      "skills",
      "release-notes",
      {
        name: "release-notes",
        description: word("Собирает заметки к выпуску из коммитов", "Writes release notes from the commits"),
        text: "---\nname: release-notes\n---\nRead `git log` since the last tag and write what the person gets.\n",
        cut: false,
        files: ["SKILL.md", "scripts/collect.sh"],
        programs: ["claude", "codex"],
      },
      { careful: true },
    ),
    item("chats", "mode", "full", { careful: true, how: "differs", here: "auto" }),
    item("allowed", "github/create_issue", null, { careful: true }),
  ],
});

/** Everything that makes the app the person's own, as crates/core/src/profile.rs has it. */
export class ProfileShelf {
  profile: Profile = { mirror: { phrases: [], asks: [], skills: [] }, parts: { look: 1 } };
  /** What is in the next file that is looked into. */
  inside: ProfileInside = inside();
  /** What a disk has said to the last one. */
  problems: string[] = [];
  private before?: Settings;
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  /** Somebody who has worked here for a while. */
  fill() {
    const parts = { phrases: 12, roles: 2, skills: 6, look: 3, keys: 1, chats: 2, overview: 1, dictation: 1, clock: 1, folders: 2, allowed: 4 };
    this.profile = { mirror: mirror(), parts, held: ["deploy/.env"] };
  }

  /** Undefined when the request is about something else. */
  answer(request: string, id: string, _url: URL, body: any): unknown {
    switch (`${request} ${id}`.trim()) {
      case "GET profile":
        return this.shown();
      case "POST profile/:id look":
        return this.inside;
      case "POST profile/:id take":
        return this.take(body);
      case "POST profile/:id back":
        return this.putBack();
      default:
        return undefined;
    }
  }

  private shown(): Profile {
    const without = (this.core.state.settings.mirrorWithout as string[] | undefined) ?? [];
    const { mirror } = this.profile;
    return {
      ...this.profile,
      mirror: {
        ...mirror,
        asks: mirror.asks.filter(({ words }) => !without.includes(`asks ${words}`)),
        skills: mirror.skills.filter(({ name }) => !without.includes(`skill ${name}`)),
      },
    };
  }

  private take({ id, items }: { id: string; items: [ProfilePart, string][] }): TakenProfile {
    if (id !== this.inside.id) throw new Refusal(word("Файл уже закрыт. Выбери его ещё раз", "The file is closed by now. Choose it once more"));
    const { state } = this.core;
    this.before = { ...state.settings };
    const parts: TakenProfile["parts"] = {};
    for (const [part, name] of items) {
      const { there } = this.inside.items.find((one) => one.part === part && one.id === name)!;
      if (name !== " never") parts[part] = (parts[part] ?? 0) + 1;
      if (["look", "keys", "chats"].includes(part)) state.settings = { ...state.settings, [name]: there };
      if (part === "clock") state.settings = { ...state.settings, clockIdeas: [{ text: name, rule: there }] };
    }
    this.tell();
    this.profile.taken = { at: new Date().toISOString(), parts, ...(this.problems.length > 0 && { problems: this.problems }) };
    return this.profile.taken;
  }

  private putBack() {
    this.core.state.settings = this.before ?? {};
    this.tell();
    this.profile.taken = undefined;
    return { back: 3, kept: 0 };
  }

  private tell() {
    const { settings, language } = this.core.state;
    this.core.push({ type: "settings", settings, language });
  }
}
