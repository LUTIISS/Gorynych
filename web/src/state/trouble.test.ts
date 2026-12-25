import { describe, expect, it } from "vitest";
import { chatHere, detailsOf, troubleOf } from "./trouble";

describe("what is told of something that has broken", () => {
  it("says what the browser has said, and where in the program", () => {
    const { where, what, trace } = troubleOf("answer", new TypeError("it is nothing"), "\n    at Answer");
    expect([where, what]).toEqual(["answer", "TypeError: it is nothing"]);
    expect(trace).toContain("trouble.test.ts");
    expect(trace).toContain("at Answer");
  });

  it("does not carry the address of the Mac out", () => {
    const before = globalThis.location;
    Object.defineProperty(globalThis, "location", { value: { origin: "https://my-mac.example" }, configurable: true });
    const error = new Error("no");
    error.stack = "a@https://my-mac.example/assets/index.js:1:2";
    expect(troubleOf("page", error).trace).toBe("a@/assets/index.js:1:2");
    Object.defineProperty(globalThis, "location", { value: before, configurable: true });
  });

  it("stays short, whatever was thrown", () => {
    expect(troubleOf("page", "x".repeat(9000)).what).toHaveLength(300);
    expect(troubleOf("page", undefined).what).toBe("undefined");
    expect(troubleOf("page", { a: 1 }).what).toBe("[object Object]");
  });

  it("says which chat was open, so that this one can be found again by its name", () => {
    expect(["/chat/3f2a-1", "/w/3f2a-1", "/chat/3f2a-1/more"].map(chatHere)).toEqual(["3f2a-1", "3f2a-1", "3f2a-1"]);
    expect(["/", "/devices", "/project/3f2a-1", "/chats"].map(chatHere)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("does not hand on the key by which the service knows the window of the app", () => {
    const browser = `Safari/605.1.15 Gorynych/${"0123456789".repeat(4)}`;
    expect(detailsOf({ where: "answer", what: "no", trace: "" }, "0.12.0", browser)).toContain("\nSafari/605.1.15\n");
  });

  it("has the version and the browser for whoever repairs it", () => {
    const words = detailsOf({ where: "answer", what: "TypeError: no", trace: "a@1\n" }, "0.12.0", "Safari");
    expect(words).toBe("Gorynych 0.12.0\nanswer: TypeError: no\nSafari\n\na@1");
  });
});
