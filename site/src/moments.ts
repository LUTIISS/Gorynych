import { cue, track } from "./time.ts";

/**
 * What happens when, in the time of the film (time.ts). The words of a scene rest from an even number to the next one, so
 * what has to be read happens there. What only leads on happens while the words change.
 *
 * What is written in the chat, and when, stands in talk.ts.
 */
const spans = {
  // 1 .. 2: the first words go, those about checking come

  /** One goes on, the second one looks on, and both rows go to the right end of the window. */
  steps: [1.03, 1.2],
  /** The list leaves the window, and the chat gets all of it. */
  nearer: [1.1, 1.8],
  /** The window follows the words above it, which need less room now. */
  lifts: [1.15, 1.75],
  toWork: [1.38, 1.47],

  // 4 .. 5: a command that needs a yes

  /** The head comes up out of the window, as the command has to wait. */
  stops: [4.38, 4.5],

  // 5 .. 6: the window becomes a phone

  narrows: [5.1, 5.75],
  chatGoes: [5.12, 5.42],
  gathers: [5.15, 5.85],
  bezelComes: [5.3, 5.75],
  locks: [5.38, 5.64],

  // 6 .. 7: a notice, a face, a yes

  unlocks: [6.14, 6.32],

  // 7 .. 8: the same phone, with what was begun in a terminal

  answeredGoes: [7.12, 7.4],
  listComes: [7.42, 7.7],

  // 8 .. 9: one of them is pressed, and somebody else goes on with it

  sheetComes: [8.22, 8.36],
  looksDown: [8.38, 8.48],
  sheetGoes: [8.64, 8.72],
  listGoes: [8.62, 8.68],
  talkComes: [8.66, 8.75],
  reachesOver: [8.66, 8.8],

  // 9 .. 10: the phone becomes the window again, except on a phone

  comesBack: [9, 9.08],
  pocketGoes: [9.08, 9.32],
  widens: [9.12, 9.75],
  bezelGoes: [9.15, 9.5],
  spreads: [9.15, 9.8],
  overviewComes: [9.38, 9.7],
  overviewComesOnPhone: [9.26, 9.5],

  // 10 .. 11: the plan is a step further, and the chats go to their columns

  toThePlan: [9.98, 10.14],
  overviewGoes: [10.32, 10.5],
  cardsFly: [10.34, 10.74],
  toTheBoard: [10.35, 10.7],
  boardComes: [10.52, 10.74],
  columnsPass: [10.6, 10.9],

  // 11 .. 12: the necks show how much is used up

  boardGoes: [11.12, 11.36],
  fromTheBoard: [11.1, 11.4],
  measures: [11.15, 11.85],
  tracksCome: [11.35, 11.85],
  limitsCome: [11.32, 11.58],

  // 12 .. 13: the other subscriptions. The first program has a second one, and less is left of it

  limitsPass: [12.15, 12.9],
  measuresMore: [12.15, 12.4],

  // 13 .. 14: the window folds up into the sheet of the mark, and the three lie down in their camp

  tracksGo: [13, 13.2],
  limitsGo: [13.03, 13.24],
  bezelGoesAtEnd: [13.1, 13.5],
  folds: [13.12, 13.7],
  comesUp: [13.5, 13.85],
} satisfies Record<string, [from: number, to: number]>;

/** How much of it is over, from 0 to 1. */
export const during = (time: number, span: keyof typeof spans, later = 0) => {
  const [from, to] = spans[span];
  return cue(time, from + later, to + later);
};

/** What happens at once, or by itself in its own time. */
export const since = {
  /** The one that checks turns to the one it checks. */
  turned: 1.08,
  /** A command waits for a yes. Whoever asks looks at the person until it is there. */
  asks: 4.42,
  /** The locked screen covers everything, and what lies under it can change. */
  covered: 5.66,
  called: 5.86,
  /** The clock of the phone goes from the middle into its corner. */
  opened: 6.24,
  faceShown: 6.44,
  known: 6.54,
  pressed: 6.72,
  allowed: 6.8,
  /** Two of the three are down then, and come up again in another place. */
  overPhone: 5.45,
  overWindow: 9.35,
  /** The conversation from the terminal, the button that takes it over, and the first word after that. */
  chosen: 8.14,
  handed: 8.57,
  goesOn: 8.77,
  stepDone: 10.2,
  /** All of them are down then. From now on they lie in the camp, which comes with the last words. */
  inCamp: 13.34,
  folded: 13.85,
};

/** How far each of the three is up out of the window. Whoever is not needed goes down. */
const ups: [moment: number, up: number][][] = [
  [[13.02, 1], [13.3, 0]],
  [[5.03, 1], [5.2, 0], [5.6, 0], [5.86, 1], [9.06, 1], [9.2, 0], [9.62, 0], [9.8, 1], [13.05, 1], [13.32, 0]],
  [[1.05, 1], [1.35, 0], [5.68, 0], [5.94, 1], [9.02, 1], [9.16, 0], [9.67, 0], [9.86, 1], [13, 1], [13.26, 0]],
];
export const up = (time: number, place: number) => track(time, ...ups[place]!);

/** How many times the one that works and the one that checks have changed places. */
export const rounds = (time: number) =>
  track(time, [2, 0], [2.16, 1], [2.36, 1], [2.52, 2], [2.62, 2], [2.78, 3], [3.28, 3], [3.6, 4]);
