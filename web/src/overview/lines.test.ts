import { describe, expect, it } from "vitest";
import { added, asOneLine, linesOf, shownLine } from "./lines";

describe("lines that are typed or pasted", () => {
  it("become one line each, without the signs of the list they come from", () => {
    expect(linesOf("- Поднять версию\n* Собрать\n2. Выложить\n- [ ] Проверить\n\n  Сказать всем  ")).toEqual([
      "Поднять версию",
      "Собрать",
      "Выложить",
      "Проверить",
      "Сказать всем",
    ]);
  });

  it("keep signs that are words", () => {
    expect(linesOf("3 дня до выпуска")).toEqual(["3 дня до выпуска"]);
    expect(linesOf("-5 градусов")).toEqual(["-5 градусов"]);
    expect(linesOf("2.5 ГБ на диске")).toEqual(["2.5 ГБ на диске"]);
  });

  it("are none when there is nothing in them", () => {
    expect(linesOf("  \n ")).toEqual([]);
  });

  it("have no break inside when they are corrected", () => {
    expect(asOneLine(" Поднять\nверсию  сегодня ")).toBe("Поднять версию сегодня");
  });

  it("are shown without the signs of Markdown", () => {
    expect(shownLine("Порядок считает `byFullness`, это **важно**")).toBe("Порядок считает byFullness, это важно");
  });

  it("go under the words that stand in the field already", () => {
    expect(added("", "Поднять версию")).toBe("Поднять версию");
    expect(added("Смотри: ", "Поднять версию")).toBe("Смотри:\nПоднять версию");
  });
});
