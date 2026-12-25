import { describe, expect, it } from "vitest";
import { keptOf } from "./lists";

describe("a list that was left", () => {
  it("keeps everything that was chosen in it", () => {
    expect(keptOf("project=site&q=menu")).toBe("?project=site&q=menu");
    expect(keptOf("by=project&project=my%20shop&column=doing")).toBe("?by=project&project=my+shop&column=doing");
  });

  it("does not keep what lay over it, nor the archive that was looked into", () => {
    expect(keptOf("open=search&for=1&project=site")).toBe("?project=site");
    expect(keptOf("tab=archive")).toBe("");
    expect(keptOf("")).toBe("");
  });
});
