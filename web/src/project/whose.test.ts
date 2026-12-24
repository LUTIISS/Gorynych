import { describe, expect, it } from "vitest";
import type { Task } from "@/api/types";
import { whoseOf } from "./whose";

const task = (more: Partial<Task> = {}) => more as Task;

describe("whose tasks are shown", () => {
  it("is what the person has chosen, also when there are none of these", () => {
    expect(whoseOf("mine", [task()])).toBe("mine");
    expect(whoseOf("all", [task({ mine: true })])).toBe("all");
  });

  it("begins with their own ones, as soon as there are any", () => {
    expect(whoseOf("", [task(), task({ mine: true })])).toBe("mine");
    expect(whoseOf("", [task({ asked: true })])).toBe("mine");
    expect(whoseOf("", [task()])).toBe("all");
    expect(whoseOf("", [])).toBe("all");
  });
});
