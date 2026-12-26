import { createElement, type FunctionComponent, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { Router } from "wouter";
import type { Account, Chat, ChatEvent, EventBody, Member } from "@/api/types";
import { BoardScreen } from "@/board/board-screen";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ChatFace } from "@/overview/chat-face";
import { ChatScreen } from "@/screens/chat";
import { ChatsScreen } from "@/screens/chats";
import { ChatList } from "@/shell/chat-list";
import { data } from "@/state/data";
import { type Data, emptyData } from "@/state/reduce";
import { PeopleOfChat } from "@/thread/people";

/**
 * Whatever an agent or a person has written, a chat opens. Drawn as a whole and without a browser, so nothing is hidden by a guard
 * (`components/broken.tsx`), and a thousand chats take a few seconds. What happens after the drawing is not seen here.
 */

const [CLAUDE, CODEX] = ["m-claude", "m-codex"];
const NOW = "2026-12-25T10:00:00.000Z";

const member = (id: string, more: Partial<Member> = {}): Member => {
  const provider = id === CLAUDE ? "claude" : "codex";
  return { id, chatId: "c", accountId: `${provider}/own`, provider, accountName: "Работа", mode: "ask", state: "idle", queued: 0, ...more };
};

const chatOf = (more: Partial<Chat> = {}): Chat => ({
  id: "c",
  rev: 1,
  projectId: "p",
  title: "Чат",
  createdAt: NOW,
  updatedAt: NOW,
  archived: false,
  members: [member(CLAUDE), member(CODEX)],
  unread: false,
  ...more,
});

const account = (provider: Account["provider"]): Account => ({
  id: `${provider}/own`,
  rev: 1,
  provider,
  name: "Основная",
  own: true,
  status: "ready",
  limits: [{ key: "five_hour", label: "5 часов", used: 100, resetsAt: NOW }],
  models: [],
});

/** Each event has a number of its own, unless it says another one. */
function eventsOf(bodies: { body: EventBody; by?: string; at?: string; seq?: number }[]): ChatEvent[] {
  return bodies.map(({ body, by, at = NOW, seq }, place) => ({ seq: seq ?? place + 1, chatId: "c", memberId: by, at, body }));
}

/** The same words wherever words can stand, in an order in which they may really come. */
function everyKind(words: string, at = NOW): ChatEvent[] {
  const file = { id: "f", name: words, size: 1 };
  const ask = (id: string): EventBody => ({
    kind: "ask",
    id,
    tool: words,
    title: words,
    detail: words,
    questions: [{ id: "q", question: words, header: words, many: false, options: [{ label: words, description: words }, { label: words }] }],
  });
  return eventsOf([
    { at, body: { kind: "user", text: words, to: [CLAUDE, CODEX], files: [file, { ...file, id: "g", picture: { width: 0, height: 0 } }] } },
    { at, by: CLAUDE, body: { kind: "answer", text: words } },
    { at, by: CLAUDE, body: { kind: "tool", id: "t", name: words, title: words, detail: words, failed: true } },
    { at, by: CLAUDE, body: { kind: "tool", id: "u", name: words, title: words, failed: false } },
    { at, by: CLAUDE, body: ask("one") },
    { at, by: CLAUDE, body: { kind: "ask_done", id: "one", allowed: true, answers: { q: [words] } } },
    { at, by: CLAUDE, body: { kind: "ask", id: "two", tool: words, title: words, detail: words, always: words } },
    { at, by: CLAUDE, body: { kind: "ask_done", id: "two", allowed: false } },
    { at, by: CLAUDE, body: { kind: "refused", id: "r", tool: words, title: words, detail: words, beyond: ["push_main"] } },
    { at, by: CLAUDE, body: { kind: "refused", id: "s", tool: words, title: `${words}.`, beyond: ["unclear"] } },
    { at, by: CLAUDE, body: { kind: "ask_done", id: "s", allowed: true } },
    { at, by: CLAUDE, body: { kind: "turn", status: "failed", problem: words } },
    { at, by: CODEX, body: { kind: "answer", text: words } },
    { at, by: CODEX, body: { kind: "turn", status: "done" } },
    { at, body: { kind: "relay", what: "check", of: [CLAUDE], to: [CODEX], text: words, round: 1, rounds: 2 } },
    { at, by: CODEX, body: { kind: "answer", text: words } },
    { at, by: CODEX, body: { kind: "note", text: words } },
    { at, body: { kind: "note", text: words } },
    { at, body: { kind: "returned", files: [words, `${words}.`], more: 3, stayed: [words], moment: words } },
    { at, body: { kind: "returned", files: [], undoes: words } },
    { at, by: CODEX, body: ask("three") },
  ]);
}

/** Chats in which the same words stand in every other place as well. */
function everywhere(words: string, at = NOW): Chat {
  const waiting = { id: "w", text: words, to: [CLAUDE], at };
  return chatOf({
    title: words,
    updatedAt: at,
    createdAt: at,
    folder: words,
    place: words,
    stage: words,
    stands: words,
    unread: true,
    outcome: "failed",
    members: [member(CLAUDE, { suggestion: words, accountName: words, role: "r" }), member(CODEX, { state: "waiting", model: words, suggestion: words })],
    former: [{ id: "gone", provider: "antigravity", accountName: words }],
    line: [waiting, { ...waiting, id: "x", now: "refused", files: [{ id: "f", name: words, size: 1 }] }],
    held: { by: "failed", members: [CLAUDE], until: at },
    yours: { check: 1, decide: 1 },
  });
}

function inside(component: FunctionComponent<any>, props: object = {}): ReactNode {
  const children = createElement(TooltipProvider, null, createElement(component, props));
  return createElement(Router, { ssrPath: "/chat/c", ssrSearch: "", children });
}

function know(chat: Chat, events: ChatEvent[], more: Partial<Data> = {}) {
  data.set({
    ...emptyData,
    ready: true,
    accounts: [account("claude"), account("codex")],
    projects: [{ id: "p", name: chat.title, path: "/Users/me/p" }],
    roles: [{ id: "r", name: chat.title, words: chat.title } as Data["roles"][number]],
    settings: { briefs: true },
    chats: [chat],
    history: { [chat.id]: { events, more: false, loaded: true, status: "idle" } },
    ...more,
  });
}

/** What a model says about it, in the words of the chat. */
function briefOf({ id, title }: Chat): Data["briefs"] {
  const item = { id: "i", text: title, done: false, by: CLAUDE, from: 2, open: title };
  const lists = { check: [item], decide: [item], left: [{ ...item, done: true }, item], done: [item], decided: [item] };
  return { [id]: { at: NOW, about: title, stands: title, outcome: title, problem: title || undefined, seq: 1, ...lists } };
}

/** The chat, what stands beside it, and every list that has it. */
function draw(chat: Chat, events: ChatEvent[], more?: Partial<Data>): string {
  know(chat, events, { briefs: briefOf(chat), ...more });
  const { id } = chat;
  const places = [
    inside(ChatScreen, { id }),
    inside(ChatScreen, { id, alone: true }),
    inside(PeopleOfChat, { chat, children: createElement(ChatFace, { chat, say: undefined }) }),
    inside(ChatList, { chats: [chat], now: Date.parse(NOW), dense: true }),
    inside(ChatsScreen),
    inside(BoardScreen),
  ];
  return places.map((place) => renderToString(place)).join("\n");
}

const words: Record<string, string> = {
  "nothing at all": "",
  "only spaces": " \n\t ",
  "an address with a question mark on a line of its own": "Готово.\nhttp://localhost:5290/?tab=2",
  "one word of a hundred thousand letters": "а".repeat(100_000),
  "fifty thousand empty lines": "\n".repeat(50_000),
  "a hundred quotes in each other": `${"> ".repeat(100)}x`,
  "a hundred lists in each other": Array.from({ length: 100 }, (_, depth) => `${"  ".repeat(depth)}- x`).join("\n"),
  "a table with a thousand columns": ["a|", "-|", "b|"].map((cell) => `|${cell.repeat(1000)}`).join("\n"),
  "a table that breaks off": "|a|b|\n|-|\n|",
  "marks that nobody closes": '**_~~`[![<a href="',
  "a code block that nobody closes": "```ts\nconst a = 1;",
  "a footnote about itself": "[^1]\n\n[^1]: [^1] см. [^1]",
  "a link to itself": "[a]\n\n[a]: [a]",
  "addresses that are none": "www. http:// http://[ mailto: a@b.c https://example.com/%E0%A4%A [x](%zz) file:///%",
  "words from the right to the left": "‮שלום עולם‬ مرحبا",
  "half a sign": "\ud83d и \udc00",
  "signs that nobody sees": "\u0000​﻿  ",
  "numbers for signs that do not exist": "&#0; &#x110000; &nichts;",
  "a page of HTML": "<script>alert(1)</script><img src=x onerror=alert(1)><!-- x --><![CDATA[x]]><?x?><details>",
  "boxes to tick with nothing behind them": "- [ ]\n- [x]\n- [ ] [ ]",
  "a letter with a thousand marks": `a${"́".repeat(1000)}`,
  "a name that every object has": "constructor",
  "another one": "__proto__",
  "a command": "/ux-copy",
  "a verdict": "**Принято**",
  "everything at once": "# \n\n> - | `a` |\n\n1. \n\n***\n---\n===\n$$x$$\n~~~\n",
};

describe("a chat opens", () => {
  beforeAll(() => {
    // As much of a browser as drawing asks for. The modules are loaded already, and nothing of it is there for them.
    const page = { dataset: {}, clientWidth: 1440, lang: "ru" };
    Object.assign(globalThis, {
      document: { documentElement: page, body: page, hidden: false, visibilityState: "visible", activeElement: null, getElementById: () => null, querySelector: () => null },
      window: { innerWidth: 1440, innerHeight: 900, opener: null, history: { state: null }, location: { href: "http://localhost/", pathname: "/", search: "" }, matchMedia: () => ({ matches: false }) },
      matchMedia: () => ({ matches: false }),
    });
  });

  it("and what was said stands in it", () => {
    const page = draw(chatOf({ title: "Вход без пароля" }), everyKind("Ссылка приходит на почту"));
    expect(page).toContain("Вход без пароля");
    expect(page.split("Ссылка приходит на почту").length).toBeGreaterThan(10);
  });

  it("and says of a message without an answer that it has none", () => {
    const over = eventsOf([
      { body: { kind: "user", text: "/model", to: [CLAUDE] } },
      { by: CLAUDE, body: { kind: "turn", status: "done" } },
    ]);
    const alone = chatOf({ members: [member(CLAUDE)] });
    expect(draw(alone, over)).toContain("Без ответа");
    expect(draw(alone, everyKind("Слова"))).not.toContain("Без ответа");
  });

  it.each(Object.entries(words))("with %s in every place where words can stand", (_name, said) => {
    expect(() => draw(everywhere(said), everyKind(said))).not.toThrow();
    // At the end of the chat, and while it is still being written.
    const [question, answer] = everyKind(said);
    const live = { [CLAUDE]: { chatId: "c", memberId: CLAUDE, block: 0, text: said, tool: { id: "t", name: said, title: said } } };
    expect(() => draw(chatOf(), [question!, answer!])).not.toThrow();
    expect(() => draw(chatOf({ members: [member(CLAUDE, { state: "working" })] }), [question!], { live })).not.toThrow();
  });

  it.each(["", "вчера", "2026-12-25T10:00:00Z", "2026-12-25T10:00:00.123456789Z", "2026-12-25T10:00:00+03:00", "0000-00-00", "+275760-09-14T00:00:00Z"])(
    "with the moment “%s”",
    (at) => {
      expect(() => draw(everywhere("Слова", at), everyKind("Слова", at))).not.toThrow();
    },
  );

  it.each<[string, () => ChatEvent[]]>([
    ["with nothing in it", () => []],
    ["when it begins in the middle of an answer", () => everyKind("Слова").slice(3)],
    ["with five thousand actions in one answer", () => eventsOf([
      { body: { kind: "user", text: "Слова", to: [CLAUDE] } },
      ...Array.from({ length: 5000 }, (_, place) => ({ by: CLAUDE, body: { kind: "tool", id: `${place}`, name: "Команда", title: `${place}`, failed: false } as const })),
    ])],
    ["when somebody has spoken who is nowhere in it", () => everyKind("Слова").map((event) => ({ ...event, memberId: event.memberId && "nobody" }))],
    ["when nobody was asked", () => eventsOf([{ body: { kind: "user", text: "Слова", to: [] } }, { by: CLAUDE, body: { kind: "answer", text: "Слова" } }])],
    ["when the word was given on by nobody to nobody", () => eventsOf([{ body: { kind: "relay", what: "check", of: [], to: [], text: "", round: 1, rounds: 1 } }, { body: { kind: "relay", what: "fix", of: [], to: [], text: "", round: 1, rounds: 1 } }])],
    ["when two events have one number, and two asks one name", () => everyKind("Слова").map((event) => ({ ...event, seq: 1, body: "id" in event.body ? { ...event.body, id: "same" } : event.body }) as ChatEvent)],
    ["with questions that offer nothing", () => eventsOf([
      { by: CODEX, body: { kind: "ask", id: "a", tool: "", title: "", detail: "", questions: [] } },
      { by: CODEX, body: { kind: "ask", id: "b", tool: "", title: "", detail: "", questions: [{ id: "q", question: "", many: true, options: [] }] } },
    ])],
    ["with answers to what nobody has asked", () => eventsOf([
      { by: CLAUDE, body: { kind: "ask_done", id: "?", allowed: true, answers: { x: [] } } },
      { by: CLAUDE, body: { kind: "read", of: 99, during: 98 } },
      { by: CLAUDE, body: { kind: "turn", status: "done" } },
    ])],
    ["with something that only a newer Mac knows", () => eventsOf([
      { body: { kind: "user", text: "Слова", to: [CLAUDE] } },
      { by: CLAUDE, body: { kind: "dream", of: "sheep" } as unknown as EventBody },
      { by: CLAUDE, body: { kind: "refused", id: "r", tool: "Команда", title: "спи", beyond: ["dream"] } as unknown as EventBody },
      { body: { kind: "dream" } as unknown as EventBody },
      { by: CLAUDE, body: { kind: "turn", status: "asleep" } as unknown as EventBody },
    ])],
  ])("%s", (_name, events) => {
    const waits = chatOf({ members: [member(CLAUDE), member(CODEX, { state: "waiting" })] });
    // Versions of what is there and of what is not, and a beginning from a chat that nobody knows.
    const versions = [{ seq: 1, ways: ["old", null] }, { seq: 1, memberId: CLAUDE, ways: [null, "new"] }, { seq: 1, memberId: "nobody", ways: [] }, { seq: 99, ways: ["x"] }];
    const others = [chatOf({ turned: 1, versions }), chatOf({ branch: { chatId: "gone", seq: 99, end: 1 } }), chatOf({ branch: { chatId: "c", seq: 1, end: 99 } })];
    for (const chat of [chatOf(), waits, ...others, chatOf({ members: [] }), chatOf({ members: [member(CLAUDE)] }), chatOf({ deletedAt: NOW }), chatOf({ projectId: "gone", place: "/Users/me/old" })]) {
      expect(() => draw(chat, events())).not.toThrow();
    }
  });
});
