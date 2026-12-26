/** The core says no, with words for the person. */
export class Refusal extends Error {
  readonly status: number;
  readonly code: string;
  /** For so many seconds nothing else will be said. Only at the entrance. */
  wait?: number;

  constructor(problem: string, status = 422, code = "refused") {
    super(problem);
    this.status = status;
    this.code = code;
  }
}
