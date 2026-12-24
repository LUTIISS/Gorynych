import type { Reply } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";

/** What the person often says, as crates/core/src/replies.rs offers it. A test says what was learned. */
export class Replies {
  learned: Reply[] = [];
  private before: Reply[] = [];
  private readonly core: MockCore;

  constructor(core: MockCore) {
    this.core = core;
  }

  answer(request: string, body: any): unknown {
    switch (request) {
      case "GET chats/:id/replies":
        return this.fitting(false);
      case "GET projects/:id/replies":
        return this.fitting(true);
      case "GET replies":
        return this.wanted;
      case "PATCH replies": {
        const now = this.learned;
        if (body.do === "never") this.learned = now.filter(({ words }) => words !== body.words);
        else this.learned = body.do === "back" ? this.before : [];
        this.before = now;
        return this.wanted;
      }
    }
    return undefined;
  }

  private get own(): string[] {
    return (this.core.state.settings.bubbles as string[] | undefined) ?? [];
  }

  /** Without what stands among the person's own. The real core also knows it in other words. */
  private get wanted(): Reply[] {
    if (this.core.state.settings.suggest === false) return [];
    return this.learned.filter(({ words }) => !this.own.includes(words));
  }

  /** With them, because this may be their moment. Whoever has a set of their own keeps room for it. */
  private fitting(isFirst: boolean): Reply[] {
    if (this.core.state.settings.suggest === false) return [];
    let room = this.own.length > 0 ? 2 : 3;
    return this.learned
      .filter(({ sign }) => (sign === "start") === isFirst)
      .map((reply): Reply => (this.own.includes(reply.words) ? { words: reply.words, by: "own", concept: reply.concept } : reply))
      .filter(({ by }) => by === "own" || (room -= 1) >= 0)
      .slice(0, 3);
  }
}

/** Somebody who has used it for a few weeks. */
export const someReplies = (): Reply[] => [
  { words: word("Запушь", "Push it"), by: "said", times: 14, sign: "commit" },
  { words: word("Проверь на телефоне", "Check it on a phone"), by: "said", times: 9, sign: "changes" },
  { words: word("Дальше", "Go on"), by: "said", times: 7, concept: "continue" },
  { words: word("Прочитай задачу и скажи, как ты её понял", "Read the task and tell me how you see it"), by: "said", times: 5, sign: "start" },
  { words: word("Сделай короче", "Make it shorter"), by: "meant" },
];
