import { expect, it } from "vitest";
import { inTurn } from "./in-turn";

function slowMac() {
  const answers: (() => void)[] = [];
  const asks = inTurn(() => new Promise((answer) => void answers.push(answer)));
  return { asks, answers, passes: () => new Promise((go) => setTimeout(go)) };
}

it("asks once more after a press, when the question on its way may be older than that", async () => {
  const { asks, answers, passes } = slowMac();
  asks.now();
  let isTold = false;
  void asks.anew().then(() => (isTold = true));
  void asks.anew();
  expect(answers).toHaveLength(1);
  answers[0]!();
  await passes();
  expect(answers).toHaveLength(2);
  expect(isTold).toBe(false);
  answers[1]!();
  await passes();
  expect(isTold).toBe(true);
  expect(answers).toHaveLength(2);
});

it("does not ask by the clock while a question is on its way", async () => {
  const { asks, answers, passes } = slowMac();
  asks.now();
  asks.now();
  expect(answers).toHaveLength(1);
  answers[0]!();
  await passes();
  asks.now();
  expect(answers).toHaveLength(2);
});
