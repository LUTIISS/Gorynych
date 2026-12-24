/** Something that goes to its goal by itself, however fast the page moves. */
export class Follower {
  isStill = true;
  private value: number;
  private readonly slow: number;

  constructor(value: number, slow: number) {
    this.value = value;
    this.slow = slow;
  }

  to(goal: number, passed: number, slow = this.slow): number {
    this.value += (goal - this.value) * (1 - Math.exp(-passed / slow));
    this.isStill = Math.abs(goal - this.value) < 0.004;
    if (this.isStill) this.value = goal;
    return this.value;
  }
}
