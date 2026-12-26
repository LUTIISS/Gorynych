import { describe, expect, it } from "vitest";
import { readPasted } from "./read";

const CODE = "0123456789abcdef0123456789abcdef01234567";

describe("a link that somebody has pasted", () => {
  it("is known by what it leads to", () => {
    expect(readPasted(` https://gorynych.tail1.ts.net/connect#${CODE}\n`)).toEqual({ kind: "mac", link: `https://gorynych.tail1.ts.net/connect#${CODE}` });
    expect(readPasted(`http://gorynych.localhost:8801/connect#${CODE}`)?.kind).toBe("mac");
    expect(readPasted("https://gorynych.tail1.ts.net/chat/abc?at=12")).toEqual({ kind: "chat", host: "gorynych.tail1.ts.net", id: "abc" });
    // As addresses are called since 0.15.0: outside, and in a browser on the Mac itself.
    expect(readPasted("https://mac-1a2b3c.tail1.ts.net/chat/abc")).toMatchObject({ kind: "chat", id: "abc" });
    expect(readPasted("http://4f2a9c1b.gorynych.localhost:8801/chat/abc")).toEqual({ kind: "chat", host: "4f2a9c1b.gorynych.localhost:8801", id: "abc" });
    expect(readPasted("claude.ai/code/session_01HJKL?from=cli&m=0")).toMatchObject({ kind: "claude", id: "session_01HJKL" });
    expect(readPasted("https://claude.ai/code/cse_9")).toMatchObject({ kind: "claude", id: "cse_9" });
    expect(readPasted("https://chatgpt.com/codex/tasks/task_e_1")?.kind).toBe("codex");
    expect(readPasted("https://github.com/me/site/issues/42#issuecomment-1")).toEqual({
      kind: "github",
      repo: "me/site",
      number: 42,
      what: "issue",
      link: "https://github.com/me/site/issues/42",
    });
    expect(readPasted("https://www.github.com/me/site/pull/7/files")).toMatchObject({ kind: "github", number: 7, what: "pull" });
  });

  it("is nothing when it is a word, a sentence, or leads somewhere else", () => {
    for (const words of [
      "",
      "вход",
      "сайт.рф",
      "посмотри https://github.com/me/site/issues/42",
      "https://github.com/me/site/issues/42 посмотри",
      "https://github.com/me/site",
      "https://github.com/me/site/issues",
      "https://claude.ai/chat/1",
      "https://claude.ai/code",
      "https://example.com/connect#short",
      `https://gorynych.tail1.ts.net/connect/more#${CODE}`,
      "https://evil.example/chat/abc",
      // Broken, and the search is drawn with it
      "https://gorynych.tail1.ts.net/chat/50%",
    ]) {
      expect(readPasted(words), words).toBeUndefined();
    }
  });
});
