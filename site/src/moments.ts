import { cue } from "./time.ts";

/**
 * What happens when, in the time of the film (time.ts). The words of a scene rest from an even number to the next one, so
 * what has to be read happens there. What only leads on happens while the words change.
 *
 * What is written in the chat, and when, stands in talk.ts.
 */
const spans = {
  // 1 .. 2: the first words go, those about checking come

  /** Only one is at work from now on: the bars of the others rise out of the window. */
  alone: [1.05, 1.5],
  /** The list leaves the window, and the chat gets all of it. */
  nearer: [1.1, 1.8],
  /** The window follows the words above it, which need less room now. */
  lifts: [1.15, 1.75],

  // 4 .. 5: a command that needs a yes

  /** The bar stops before the window, as the command does. */
  stops: [4.38, 4.5],

  // 5 .. 6: the window becomes a phone

  goesOn: [5.1, 5.4],
  narrows: [5.1, 5.75],
  chatGoes: [5.12, 5.42],
  /** The braid does not come undone, it goes out to the right. */
  braidGoes: [5.1, 5.8],
  gathers: [5.15, 5.85],
  bezelComes: [5.3, 5.75],
  locks: [5.38, 5.64],

  // 6 .. 7: a notice, a face, a yes

  unlocks: [6.14, 6.32],

  // 7 .. 8: the phone becomes the window again, except on a phone

  pocketGoes: [7.08, 7.32],
  risesAgain: [7.1, 7.4],
  widens: [7.12, 7.75],
  bezelGoes: [7.15, 7.5],
  spreads: [7.15, 7.8],
  overviewComes: [7.38, 7.7],
  overviewComesOnPhone: [7.26, 7.5],

  // 8 .. 9: the plan is a step further, and the chats go to their columns

  toThePlan: [7.98, 8.14],
  overviewGoes: [8.32, 8.5],
  cardsFly: [8.34, 8.74],
  fallsIn: [8.35, 8.7],
  boardComes: [8.52, 8.74],
  columnsPass: [8.6, 8.9],

  // 9 .. 10: the bars show how much is used up

  boardGoes: [9.12, 9.36],
  risesOnceMore: [9.1, 9.4],
  measures: [9.15, 9.85],
  tracksCome: [9.35, 9.85],
  limitsCome: [9.32, 9.58],

  // 10 .. 11: the other subscriptions

  limitsPass: [10.15, 10.9],

  // 11 .. 12: the window takes the bars in and folds up into the mark

  tracksGo: [11, 11.3],
  limitsGo: [11.03, 11.24],
  takesIn: [11.05, 11.45],
  endsAtEdge: [11.05, 11.2],
  bezelGoesAtEnd: [11.1, 11.5],
  folds: [11.12, 11.7],
  shortens: [11.1, 11.6],
  getsItsMeasure: [11.3, 11.9],
} satisfies Record<string, [from: number, to: number]>;

/** How much of it is over, from 0 to 1. */
export const during = (time: number, span: keyof typeof spans, later = 0) => {
  const [from, to] = spans[span];
  return cue(time, from + later, to + later);
};

/** What happens at once, or by itself in its own time. */
export const since = {
  /** The locked screen covers everything, and what lies under it can change. */
  covered: 5.66,
  called: 5.86,
  /** The clock of the phone goes from the middle into its corner. */
  opened: 6.24,
  faceShown: 6.44,
  known: 6.54,
  pressed: 6.72,
  allowed: 6.8,
  stepDone: 8.2,
  folded: 11.85,
};
