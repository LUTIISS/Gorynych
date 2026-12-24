import type { Cell } from "@/api/types";

export const textOf = (cell: Cell | undefined): string => (typeof cell === "string" ? cell : (cell?.text ?? ""));

/** The name of a column in a table: A, B, …, Z, AA. */
export function columnName(at: number): string {
  let name = "";
  for (let left = at + 1; left > 0; left = Math.floor((left - 1) / 26)) name = String.fromCharCode(65 + ((left - 1) % 26)) + name;
  return name;
}

export interface Column {
  /** In letters. */
  width: number;
  /** Numbers stand under one another by their ends. */
  isNumber: boolean;
}

/** Of a text that is longer than this one sees the beginning, and all of it after a press. */
const WIDEST = 42;
const NARROWEST = 4;
/** What stands further down is as wide as this or is cut. */
const LOOKED_AT = 400;

const NUMBER = /^[-+−]?[\d\s  '.,]*\d\s?[%₽€$£¥]?$|^[$€£¥₽]\s?[-+−]?[\d\s '.,]*\d$/;

/** How wide every column has to be, and which of them have numbers. `head`: the first row only says what stands below. */
export function columnsOf(rows: readonly (readonly Cell[])[], head: boolean): Column[] {
  const looked = rows.slice(0, LOOKED_AT);
  const count = looked.reduce((most, row) => Math.max(most, row.length), 0);
  return Array.from({ length: count }, (_, at) => {
    const cells = looked.map((row) => textOf(row[at]));
    const values = cells.slice(head ? 1 : 0).filter((cell) => cell !== "");
    const numbers = values.filter((cell) => NUMBER.test(cell)).length;
    const longest = cells.reduce((most, cell) => Math.max(most, cell.length), 0);
    return { width: Math.min(WIDEST, Math.max(NARROWEST, longest)), isNumber: values.length > 0 && numbers >= values.length * 0.8 };
  });
}
