import { describe, expect, it } from "vitest";
import { findVerdict } from "./verdict";

describe("the verdict of the one who checks", () => {
  // The same answers as in the test of the core (crates/core/src/relay.rs), so that both find the same.
  it.each([
    [["Смотрю изменения.", "Принято\n\nТесты зелёные."], "good"],
    [["**Доработать**\n\n1. Нет теста"], "again"],
    [["Доработать: две находки"], "again"],
    [["Доработать\n1. Опечатка", "Проверил ещё раз.\n\n«Принято»"], "good"],
    [["Решение принято хорошее, доработать нечего, но на всякий случай посмотрю ещё на соседний модуль"], undefined],
    [["Looking at the changes.", "Approved\n\nThe tests are green."], "good"],
    [["**Changes requested**\n\n1. There is no test"], "again"],
    [["Changes requested: two findings"], "again"],
    [["Всё хорошо"], undefined],
    [[], undefined],
  ])("is a line of its own: %j", (answers, verdict) => {
    expect(findVerdict(answers)?.verdict).toBe(verdict);
  });

  it("is not a long sentence that only begins like one", () => {
    expect(findVerdict(["Принято решение оставить этот модуль как есть, потому что правка затронет всех"])).toBeUndefined();
    expect(findVerdict(["Доработать стоит и соседний модуль, но это уже другая задача, её лучше вынести"])).toBeUndefined();
    expect(findVerdict(["Approved by the one who wrote this module, and it has worked like that for a year"])).toBeUndefined();
  });

  it("goes from the answer it stands in, and nothing else goes with it", () => {
    expect(findVerdict(["Смотрю.", "## Доработать\n\n1. Нет теста"])).toMatchObject({ place: 1, rest: "\n1. Нет теста" });
    // The line says more than the word, and that must not get lost.
    expect(findVerdict(["Доработать: две находки\n1. Опечатка"])?.rest).toBe("Доработать: две находки\n1. Опечатка");
    expect(findVerdict(["Принято"])?.rest).toBe("");
  });
});
