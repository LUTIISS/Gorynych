import { memo, type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import { readPaperTable } from "@/api/calls";
import { Problem } from "@/api/request";
import type { Cell, PaperTable, Sight, Why } from "@/api/types";
import { cn } from "@/lib/cn";
import { text } from "@/text";
import { type Column, columnName, columnsOf, textOf } from "./cells";
import { type About, Foot } from "./foot";
import { useMayPull } from "./pull";
import { Coming, NotShown } from "./states";
import { type ReadPlace, useReadPlace } from "./use-read-place";

/** Letters on a coloured cell that says nothing of its letters. */
const INK = "#1c1c1f";

/** So many rows are drawn together, and only those that are near. */
const TOGETHER = 60;

interface TableViewProps extends ReadPlace {
  chatId: string;
  sight: Sight;
}

type Read = { of: string } & ({ said: PaperTable } | { why: Why | "no_connection" });

/** A table, one sheet at a time. A press on a cell shows all that stands in it. */
export function TableView({ chatId, sight: { path, name, version }, ...reading }: TableViewProps) {
  const [sheet, setSheet] = useState(0);
  const [read, setRead] = useState<Read>();
  const of = `${version} ${sheet}`;
  useEffect(() => {
    const asked = new AbortController();
    readPaperTable(chatId, path, sheet, asked.signal).then(
      (said) => setRead({ of, said }),
      (error) => {
        if (asked.signal.aborted) return;
        const code = error instanceof Problem ? error.code : "";
        setRead({ of, why: code in text.papers.why ? (code as Why) : "no_connection" });
      },
    );
    return () => asked.abort();
  }, [chatId, path, of]);

  if (!read) return <Coming />;
  if ("why" in read) return <NotShown why={read.why} />;
  return <Sheet key={sheet} name={name} table={read.said} sheet={sheet} onSheet={setSheet} {...reading} />;
}

interface SheetProps extends ReadPlace {
  name: string;
  table: PaperTable;
  sheet: number;
  onSheet(sheet: number): void;
}

interface Chosen {
  row: number;
  column: number;
}

function Sheet({ name, table: { sheets, rows, more }, sheet, onSheet, ...reading }: SheetProps) {
  const box = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<Chosen>();
  useMayPull(() => (box.current?.scrollTop ?? 0) <= 0);
  useReadPlace(box, reading);
  // A file of plain text says in its first line what stands below. A sheet of a real table may begin anywhere.
  const hasHead = sheets.length === 0 && rows.length > 1;
  const columns = useMemo(() => columnsOf(rows, hasHead), [rows, hasHead]);
  const body = useMemo(() => (hasHead ? rows.slice(1) : rows), [rows, hasHead]);
  const words = text.papers.table;
  if (columns.length === 0) {
    return (
      <>
        <p className="flex-1 bg-card p-5 text-small text-muted-foreground">{words.empty}</p>
        <Foot>{sheets.length > 1 ? <Sheets sheets={sheets} sheet={sheet} onSheet={onSheet} /> : null}</Foot>
      </>
    );
  }

  const first = hasHead ? 2 : 1;
  const digits = String(body.length + first).length;
  const parts = Array.from({ length: Math.ceil(body.length / TOGETHER) }, (_, part) => part * TOGETHER);
  const onClick = ({ target }: MouseEvent) => {
    const cell = target instanceof Element ? target.closest<HTMLElement>("[data-cell]") : null;
    const [row, column] = (cell?.dataset.cell ?? "").split(" ").map(Number);
    if (row === undefined || column === undefined) return;
    setChosen(chosen?.row === row && chosen.column === column ? undefined : { row, column });
  };
  const about = chosen && placeOf(chosen, first, sheets.length > 1 ? sheets[sheet] : undefined, hasHead);
  const whole = chosen && textOf(body[chosen.row]?.[chosen.column]);
  return (
    <>
      <div
        ref={box}
        role="region"
        aria-label={name}
        tabIndex={0}
        className="scroller-both quiet-scrollbar min-h-0 flex-1 bg-card -outline-offset-2"
      >
        <table onClick={onClick} className="table-fixed border-separate border-spacing-0 text-small tabular-nums">
          <colgroup>
            <col style={{ width: `calc(${digits}ch + 1.5rem)` }} />
            {columns.map(({ width }, at) => (
              <col key={at} style={{ width: `calc(${width}ch + 1.75rem)` }} />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-10">
            <tr>
              <th aria-label={words.number} className="sticky start-0 z-10 h-8 border-e border-b bg-raised" />
              {columns.map(({ isNumber }, at) => (
                <th
                  key={at}
                  scope="col"
                  title={hasHead ? textOf(rows[0]?.[at]) : undefined}
                  className={cn(
                    "h-8 truncate border-b bg-raised px-3 font-medium",
                    hasHead ? (isNumber ? "text-end" : "text-start") : "text-center text-muted-foreground",
                  )}
                >
                  {hasHead ? textOf(rows[0]?.[at]) : columnName(at)}
                </th>
              ))}
            </tr>
          </thead>
          {parts.map((from) => (
            <Rows
              key={from}
              rows={body}
              from={from}
              first={first}
              columns={columns}
              chosen={chosen && chosen.row >= from && chosen.row < from + TOGETHER ? chosen : undefined}
            />
          ))}
        </table>
        {more ? <p className="sticky start-0 w-fit px-4 py-3 text-small text-muted-foreground">{words.more(more)}</p> : null}
      </div>
      {about && whole ? (
        <p role="status" className="quiet-scrollbar flex max-h-28 shrink-0 gap-2.5 overflow-y-auto border-t bg-card px-4 py-2.5 text-small select-text">
          <span className="shrink-0 font-medium text-muted-foreground">{about.cell ?? about.lines?.[0]}</span>
          <span className="min-w-0 whitespace-pre-wrap wrap-anywhere">{whole}</span>
        </p>
      ) : null}
      <Foot about={about}>{sheets.length > 1 ? <Sheets sheets={sheets} sheet={sheet} onSheet={onSheet} /> : null}</Foot>
    </>
  );
}

/** As the person would call the place: a cell of a table, a line of a file of plain text. */
function placeOf({ row, column }: Chosen, first: number, sheet: string | undefined, isPlain: boolean): About {
  if (isPlain) return { lines: [row + first, row + first] };
  return { cell: `${columnName(column)}${row + first}`, sheet };
}

interface RowsProps {
  rows: readonly (readonly Cell[])[];
  from: number;
  /** The number of the first row, as the file counts them. */
  first: number;
  columns: readonly Column[];
  chosen: Chosen | undefined;
}

/** Holds the place of its rows, and has them only while they are near. */
const Rows = memo(function Rows({ rows, from, first, columns, chosen }: RowsProps) {
  const place = useRef<HTMLTableSectionElement>(null);
  const [isNear, setNear] = useState(from === 0);
  const own = rows.slice(from, from + TOGETHER);
  useEffect(() => {
    const { current: element } = place;
    if (!element) return;
    const watcher = new IntersectionObserver(([entry]) => setNear(entry?.isIntersecting ?? false), {
      root: element.closest(".scroller-both"),
      rootMargin: "1000px 0px",
    });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);
  return (
    <tbody ref={place}>
      {isNear ? (
        own.map((row, at) => (
          <tr key={at}>
            <th scope="row" className="sticky start-0 h-8 border-e border-b bg-raised px-2 text-center font-normal text-muted-foreground">
              {from + at + first}
            </th>
            {columns.map(({ isNumber }, column) => {
              const cell = row[column];
              const { bold, fill, ink = INK, end } = typeof cell === "object" ? cell : {};
              const isChosen = chosen?.row === from + at && chosen.column === column;
              return (
                <td
                  key={column}
                  data-cell={`${from + at} ${column}`}
                  // Colours were chosen for paper, and only together: at night the letters of the page would not be seen on them.
                  style={fill ? { backgroundColor: fill, color: ink } : undefined}
                  className={cn(
                    "h-8 cursor-pointer truncate border-e border-b px-3",
                    (end ?? isNumber) && "text-end",
                    bold && "font-semibold",
                    isChosen && "outline-2 -outline-offset-2 outline-ring",
                  )}
                >
                  {textOf(cell)}
                </td>
              );
            })}
          </tr>
        ))
      ) : (
        <tr aria-hidden="true">
          <td colSpan={columns.length + 1} style={{ height: `${own.length * 2}rem` }} />
        </tr>
      )}
    </tbody>
  );
});

function Sheets({ sheets, sheet, onSheet }: Pick<SheetProps, "sheet" | "onSheet"> & { sheets: string[] }) {
  return (
    <div role="group" aria-label={text.papers.table.sheets} className="no-scrollbar fade-aside flex min-w-0 gap-0.5 overflow-x-auto overscroll-x-contain">
      {sheets.map((name, at) => (
        <button
          key={at}
          type="button"
          aria-pressed={at === sheet}
          onClick={() => onSheet(at)}
          className={cn(
            "h-control max-w-40 shrink-0 truncate rounded-lg px-3 text-small font-medium",
            at === sheet ? "bg-selected shadow-soft" : "text-soft-foreground hover:bg-hover",
          )}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
