import { describe, expect, it } from "vitest";
import { columnName, columnsOf } from "./cells";

describe("a table", () => {
  it("calls its columns as every table does", () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(columnName)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
  });

  it("gives every column the room that its words need, and no more than one can read", () => {
    const columns = columnsOf([["Имя", "Цена", "Заметка"], ["Ёлка", "1 200,50", "а".repeat(300)], ["Шар", "90"]], true);
    expect(columns.map(({ width }) => width)).toEqual([4, 8, 42]);
    expect(columns.map(({ isNumber }) => isNumber)).toEqual([false, true, false]);
  });

  it("knows a number however it is written, and does not take a date or a phone for one", () => {
    const isNumber = (...values: string[]) => columnsOf(values.map((value) => [value]), false)[0]!.isNumber;
    expect(isNumber("12", "-3,5", "1 000 000", "15 %", "$1,200.00", "€ 90")).toBe(true);
    expect(isNumber("24.12.2026 г.", "вчера")).toBe(false);
    expect(isNumber("+7 (900) 000-00-00")).toBe(false);
    expect(isNumber("", "")).toBe(false);
  });
});
