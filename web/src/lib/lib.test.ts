import { describe, expect, it } from "vitest";
import { guessDeviceName } from "./device";
import { type Hands, isSearchShortcut, type KeyPress, sendsMessage } from "./keys";
import { codeOfLink, isOnlyForThisMac } from "./link";
import { shortName } from "./names";
import { shortPath } from "./path";
import { plural } from "./plural";
import { ago, countdown, shortAgo } from "./time";
import { chatAddress, inApp } from "./windows";

describe("Enter in the composer", () => {
  const enter: KeyPress = {
    key: "Enter",
    code: "Enter",
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    isComposing: false,
  };
  const desk: Hands = { touch: false, wide: true, onScreenKeyboard: false };
  const phone: Hands = { touch: true, wide: false, onScreenKeyboard: true };
  const tablet: Hands = { touch: true, wide: true, onScreenKeyboard: false };

  it("sends on a real keyboard, and with Shift breaks the line", () => {
    expect(sendsMessage(enter, desk)).toBe(true);
    expect(sendsMessage({ ...enter, shiftKey: true }, desk)).toBe(false);
    expect(sendsMessage({ ...enter, altKey: true }, desk)).toBe(false);
  });

  it("does not send a word that is still being composed", () => {
    expect(sendsMessage({ ...enter, isComposing: true }, desk)).toBe(false);
  });

  it("breaks the line on a phone", () => {
    expect(sendsMessage(enter, phone)).toBe(false);
    expect(sendsMessage(enter, { ...phone, onScreenKeyboard: false })).toBe(false);
  });

  it("sends on a tablet only from an attached keyboard", () => {
    expect(sendsMessage(enter, tablet)).toBe(true);
    expect(sendsMessage({ ...enter, code: "Unidentified" }, tablet)).toBe(false);
    expect(sendsMessage(enter, { ...tablet, onScreenKeyboard: true })).toBe(false);
  });

  it("always sends with Command or Control", () => {
    expect(sendsMessage({ ...enter, metaKey: true }, phone)).toBe(true);
    expect(sendsMessage({ ...enter, ctrlKey: true }, desk)).toBe(true);
  });

  it("does not care about other keys", () => {
    expect(sendsMessage({ ...enter, key: "a", metaKey: true }, desk)).toBe(false);
  });
});

describe("the key that opens the search", () => {
  const key = { code: "KeyK", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

  it("is Command+K on a Mac, where Control+K belongs to the text", () => {
    expect(isSearchShortcut({ ...key, metaKey: true }, true)).toBe(true);
    expect(isSearchShortcut({ ...key, ctrlKey: true }, true)).toBe(false);
  });

  it("is Control+K elsewhere, and nothing more than that", () => {
    expect(isSearchShortcut({ ...key, ctrlKey: true }, false)).toBe(true);
    expect(isSearchShortcut({ ...key, metaKey: true }, false)).toBe(false);
    expect(isSearchShortcut({ ...key, ctrlKey: true, shiftKey: true }, false)).toBe(false);
    expect(isSearchShortcut({ ...key, ctrlKey: true, code: "KeyL" }, false)).toBe(false);
    expect(isSearchShortcut(key, false)).toBe(false);
  });
});

describe("a chat in a window of its own", () => {
  it("has an address like the chat in the page, also at a message", () => {
    expect(chatAddress("c1")).toBe("/chat/c1");
    expect(chatAddress("c1", 0)).toBe("/chat/c1?at=0");
    expect(chatAddress("c1", 58, true)).toBe("/w/c1?at=58");
  });

  it("knows the app from a browser by one word", () => {
    const safari = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
    expect(inApp(`${safari} Fugue/0f3a`)).toBe(true);
    expect(inApp(`${safari} Version/26.0 Safari/605.1.15`)).toBe(false);
  });
});

describe("the name of the device", () => {
  const guess = (userAgent: string, maxTouchPoints = 0) => guessDeviceName({ userAgent, maxTouchPoints });

  it("is told by the browser", () => {
    expect(guess("Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Version/26.0 Mobile/15E148 Safari/604.1", 5)).toBe(
      "iPhone",
    );
    expect(guess("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/26.0 Safari/605.1.15")).toBe("Mac");
    expect(guess("Mozilla/5.0 (Linux; Android 16; Pixel 10) Chrome/150.0 Mobile Safari/537.36", 5)).toBe("Телефон Android");
    expect(guess("something else")).toBe("");
  });

  it("knows an iPad that calls itself a Mac", () => {
    expect(guess("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/26.0 Safari/605.1.15", 5)).toBe("iPad");
  });
});

describe("the short name of a member", () => {
  const personal = { provider: "claude", accountName: "Личный" } as const;
  const work = { provider: "claude", accountName: "Работа" } as const;
  const codex = { provider: "codex", accountName: "Codex" } as const;

  it("is the provider while there is one such account in the chat", () => {
    expect(shortName(personal, [personal, codex])).toBe("Claude");
  });

  it("adds the account when there are two", () => {
    expect(shortName(personal, [personal, work, codex])).toBe("Claude Личный");
    expect(shortName(codex, [codex, codex])).toBe("Codex");
  });
});

describe("words about time", () => {
  const now = new Date(2026, 11, 23, 14, 0).getTime();
  const before = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

  it("are short in lists", () => {
    expect([0, 5, 59, 60, 600].map((minutes) => shortAgo(before(minutes), now))).toEqual([
      "сейчас",
      "5 мин",
      "59 мин",
      "1 ч",
      "10 ч",
    ]);
    expect(shortAgo(before(15 * 60), now)).toBe("вчера");
    expect(shortAgo(before(5 * 1440), now)).toBe("18 дек.");
    expect(shortAgo(before(400 * 1440), now)).toMatch(/2025/);
  });

  it("are full in sentences", () => {
    expect(ago(before(0), now)).toBe("только что");
    expect(ago(before(7), now)).toBe("7 мин назад");
    expect(ago(before(180), now)).toBe("3 ч назад");
  });

  it("count down in minutes and seconds", () => {
    expect([600_000, 247_000, 59_400, 0, -5000].map(countdown)).toEqual(["10:00", "4:07", "1:00", "0:00", "0:00"]);
  });
});

describe("the path of a project", () => {
  it("begins at the home folder", () => {
    expect(shortPath("/Users/me/Projects/site")).toBe("~/Projects/site");
    expect(shortPath("/Volumes/HDD/site")).toBe("/Volumes/HDD/site");
    expect(shortPath("/Users/me")).toBe("/Users/me");
  });
});

describe("Russian plurals", () => {
  it("follow the last digits", () => {
    const words = (n: number) => plural(n, "действие", "действия", "действий");
    expect([1, 2, 5, 11, 12, 21, 22, 25, 111].map(words)).toEqual([
      "действие",
      "действия",
      "действий",
      "действий",
      "действий",
      "действие",
      "действия",
      "действий",
      "действий",
    ]);
  });
});

describe("a connection link", () => {
  it("gives its code, pasted as a whole or only the end of it", () => {
    expect(codeOfLink(" https://hq.example.com/connect#a1b2c3d4e5f6 \n")).toBe("a1b2c3d4e5f6");
    expect(codeOfLink("#a1b2c3d4e5f6")).toBe("a1b2c3d4e5f6");
    expect(codeOfLink("a1b2c3d4e5f6")).toBe("a1b2c3d4e5f6");
  });

  it("is good only on this Mac when it names no machine", () => {
    const only = (address: string) => isOnlyForThisMac(`${address}/connect#a1b2c3d4e5f6`);
    expect(["http://fugue.localhost:8800", "http://localhost:8800", "http://127.0.0.1:8800", "http://[::1]:8800"].map(only)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(["https://hq.example.com", "http://192.168.1.20:8800", "http://mac.local:8800"].map(only)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("is told from other words", () => {
    expect(codeOfLink("")).toBeUndefined();
    expect(codeOfLink("https://hq.example.com/connect")).toBeUndefined();
    expect(codeOfLink("https://hq.example.com/connect#")).toBeUndefined();
    expect(codeOfLink("привет, вот ссылка")).toBeUndefined();
  });
});
