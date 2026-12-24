/** What the one who checks has decided. */
type Verdict = "good" | "again";

const beginnings: [string, Verdict][] = [
  ["принято", "good"],
  ["approved", "good"],
  ["доработать", "again"],
  ["changes requested", "again"],
];
/** A longer line is a sentence that only begins like a verdict. */
const LONGEST = 60;

/** The letters in the middle of a line, without the signs around them: "**Доработать**" is a verdict too. */
const inside = (line: string) => line.replace(/^\P{Alphabetic}+|\P{Alphabetic}+$/gu, "").toLowerCase();

function verdictIn(line: string): Verdict | undefined {
  const words = inside(line);
  if ([...words].length >= LONGEST) return undefined;
  return beginnings.find(([beginning]) => words.startsWith(beginning))?.[1];
}

interface Found {
  verdict: Verdict;
  /** Which of the answers it stands in. */
  place: number;
  /** That answer without the line, if the line says nothing else. */
  rest: string;
}

/**
 * The last line that is a verdict, found as the core finds it (crates/core/src/relay.rs): before it the member may have
 * said what it is looking at. Whatever else stands in that line stays in the answer.
 */
export function findVerdict(answers: string[]): Found | undefined {
  for (let place = answers.length - 1; place >= 0; place -= 1) {
    const lines = answers[place]!.split("\n");
    const at = lines.findLastIndex((line) => verdictIn(line) !== undefined);
    if (at === -1) continue;
    const isAlone = beginnings.some(([beginning]) => inside(lines[at]!) === beginning);
    return {
      verdict: verdictIn(lines[at]!)!,
      place,
      rest: isAlone ? lines.toSpliced(at, 1).join("\n") : answers[place]!,
    };
  }
  return undefined;
}
