import { describe, expect, it, vi } from "vitest";
import type { Account, Provider } from "@/api/types";
import { guessDeviceName, kindOf } from "./device";
import { type Hands, type KeyPress, sendsMessage } from "./keys";
import { codeOfLink, leadsElsewhere, onThisMac } from "./link";
import { initialsOf, shortName, signOf, toolName } from "./names";
import { shortPath } from "./path";
import { plural } from "./plural";
import { ago, countdown, dayName, isOvernight, shortAgo } from "./time";
import { chatAddress } from "./windows";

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

describe("a chat in a window of its own", () => {
  it("has an address like the chat in the page, also at a message", () => {
    expect(chatAddress("c1")).toBe("/chat/c1");
    expect(chatAddress("c1", 0)).toBe("/chat/c1?at=0");
    expect(chatAddress("c1", 58, true)).toBe("/w/c1?at=58");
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

describe("the kind of the device", () => {
  const kind = (userAgent: string, maxTouchPoints = 0) => kindOf({ userAgent, maxTouchPoints });

  it("is told apart also where an iPad pretends to be a Mac", () => {
    expect(kind("Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)", 5)).toBe("iphone");
    expect(kind("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe("ipad");
    expect(kind("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("other");
    expect(kind("Mozilla/5.0 (Linux; Android 16) Mobile", 5)).toBe("other");
  });
});

describe("a link that is called by an address", () => {
  it("says where it leads when that is somewhere else", () => {
    for (const [called, href, elsewhere] of [
      ["github.com/good/repo", "https://evil.example/x", "evil.example"],
      ["https://github.com", "https://github.com.evil.example:8443/", "github.com.evil.example:8443"],
      ["bank.ru", "https://bаnk.ru", "xn--bnk-6cd.ru"],
      // The letters "а" of the first one are Russian, and it says so itself.
      ["gіthub.com", "https://github.com/", "github.com"],
      ["www.example.com", "https://example.com/", undefined],
      ["example.com/a", "http://EXAMPLE.com/a", undefined],
      ["Задача 12", "https://tracker.example/12", undefined],
      ["src/main.rs", "https://github.com/a/b/blob/main/src/main.rs", undefined],
      ["README.md", "https://github.com/a/b", undefined],
      ["", "https://example.com", undefined],
      ["example.com", "mailto:somebody@example.com", undefined],
    ] as const) {
      expect(leadsElsewhere(called, href), `${called} ${href}`).toBe(elsewhere);
    }
  });
});

describe("the page on the Mac itself", () => {
  it("is known by the names that the service has there, and by no other", () => {
    const at = (address: string) => {
      vi.stubGlobal("location", new URL(address));
      return onThisMac();
    };
    for (const name of ["4f2a9c1b.gorynych.localhost", "gorynych.localhost", "localhost", "127.0.0.1", "[::1]"]) expect(at(`http://${name}:8800/`), name).toBe(true);
    for (const address of ["https://gorynych.tail1a2b3c.ts.net/", "https://localhost:8443/", "http://192.168.1.20:8800/", "http://mac.local/"]) {
      expect(at(address), address).toBe(false);
    }
    vi.unstubAllGlobals();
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

  it("is only the letters that tell two accounts apart, where a phone has no room for more", () => {
    const again = { provider: "claude", accountName: "Работа дома" } as const;
    expect(initialsOf(personal, [personal, codex])).toBe("");
    expect([personal, work].map((one) => initialsOf(one, [personal, work, codex]))).toEqual(["Л", "Р"]);
    expect([work, again].map((one) => initialsOf(one, [work, again]))).toEqual(["Работа", "Работа "]);
  });
});

describe("the letter of a further account", () => {
  const account = (provider: Provider, name: string, own = false): Account => ({
    id: `${provider}/${name}`,
    rev: 1,
    provider,
    name,
    own,
    status: "ready",
    limits: [],
    models: [],
  });
  const main = account("claude", "Основная", true);
  const signs = (...further: Account[]) => further.map((one) => signOf(one, [main, ...further]));

  it("is the first one of its name, and the main account needs none", () => {
    const [work, studio] = [account("claude", "Работа"), account("claude", "студия")];
    expect(signs(work, studio)).toEqual(["Р", "С"]);
    expect(signOf(main, [main, work, studio])).toBe("");
  });

  it("is a number where two begin with the same letter, and other programs do not count", () => {
    expect(signs(account("claude", "Работа"), account("claude", "Рабочий"))).toEqual(["1", "2"]);
    expect(signs(account("claude", "Работа"), account("codex", "Работа"))).toEqual(["Р", "Р"]);
  });
});

describe("the name of a tool that is allowed for good", () => {
  it("is what the ask has called it", () => {
    expect(toolName("figma/use_figma")).toBe("figma: use_figma");
    expect(toolName("files/read/all")).toBe("files: read/all");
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

  it("name a day over what was done on it", () => {
    const now = new Date(2026, 11, 24, 0, 30).getTime();
    const on = (...date: [number, number, number, number]) => dayName(new Date(...date).toISOString(), now);
    expect(on(2026, 11, 24, 0)).toBe("Сегодня");
    expect(on(2026, 11, 23, 23)).toBe("Вчера");
    expect(on(2026, 11, 22, 23)).toBe("Вторник, 22 декабря");
    expect(on(2025, 11, 24, 12)).toBe("24 декабря 2025 г.");
  });

  it("speak of a night only when somebody was away in the middle of it, and not for days", () => {
    const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
    const slept = (left: Date, back: Date) => isOvernight(left.toISOString(), back.getTime());
    expect(slept(at(23, 23, 40), at(24, 7, 50))).toBe(true);
    expect(slept(at(24, 1, 30), at(24, 9))).toBe(true);
    expect(slept(at(24, 10), at(24, 15)), "a long lunch").toBe(false);
    expect(slept(at(24, 4), at(24, 9)), "after a night at work").toBe(false);
    expect(slept(at(21, 22), at(24, 9)), "a weekend").toBe(false);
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

  it("is told from other words", () => {
    expect(codeOfLink("")).toBeUndefined();
    expect(codeOfLink("https://hq.example.com/connect")).toBeUndefined();
    expect(codeOfLink("https://hq.example.com/connect#")).toBeUndefined();
    expect(codeOfLink("привет, вот ссылка")).toBeUndefined();
  });
});
