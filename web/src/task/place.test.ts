import { describe, expect, it } from "vitest";
import { firstTaskIn, isReadHere, subjectOf, taskAt, urlOf } from "./place";

describe("the address of a task", () => {
  it("tells which one it is, also with a comment behind it", () => {
    const place = { host: "github.com", repository: "studio/site.ru", number: 12 };
    for (const end of ["", "#issuecomment-1", "?tab=1", "/files"]) {
      expect(taskAt(`https://github.com/studio/site.ru/pull/12${end}`), end).toEqual(place);
    }
    for (const other of [
      undefined,
      "https://github.com/studio/site.ru",
      "https://github.com/studio/site.ru/issues",
      "https://github.com/orgs/studio/projects/12",
      "http://github.com/studio/site.ru/issues/12",
      "javascript:alert(1)//https://github.com/studio/site.ru/issues/12",
    ]) {
      expect(taskAt(other), other).toBeUndefined();
    }
  });

  it("leads to a task here, but not to its changes and not to another GitHub", () => {
    const repository = "https://github.com/studio/site";
    const isHere = (href: string | undefined) => isReadHere(href, repository);
    for (const href of [`${repository}/issues/12`, "https://github.com/club/app/pull/3/", `${repository}/pull/12#issuecomment-99`]) {
      expect(isHere(href), href).toBe(true);
    }
    for (const href of [
      undefined,
      `${repository}/pull/12/files`,
      `${repository}/pull/12/files#diff-1`,
      `${repository}/pull/12#discussion_r1`,
      `${repository}/pull/12/checks`,
      "https://github.example.com/studio/site/issues/12",
      "https://github.com.example.com/studio/site/issues/12",
      "https://example.com/#12",
    ]) {
      expect(isHere(href), href).toBe(false);
    }
  });

  it("is found in the words that a chat begins with, and a pull request is only looked at", () => {
    const url = "https://github.com/studio/site/issues/12";
    expect(firstTaskIn(`Возьми задачу #12: Подвал\n${url}\nСрочно`)).toBe(url);
    expect(firstTaskIn(`Смотри ${url}, а потом https://github.com/studio/site/issues/13`)).toBe(url);
    for (const other of ["", "Почини #12", "https://github.com/studio/site/pull/12", "https://github.com/studio/site/issues", `${url}abc`]) {
      expect(firstTaskIn(other), other).toBeUndefined();
    }
  });

  it("is short in the address of the page, and whole again when it is read", () => {
    const url = "https://github.com/studio/site/issues/12";
    expect(subjectOf(url)).toBe("github.com/studio/site/issues/12");
    expect(urlOf(subjectOf(url))).toBe(url);
  });
});
