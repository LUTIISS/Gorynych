import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { carry } from "./carry";

/** A pretend way to the Mac. The test says how far the file has come, and what the Mac answers. */
class Road {
  static last: Road;
  status = 200;
  responseText = "";
  onload = () => {};
  onerror = () => {};
  onabort = () => {};
  onloadend = () => {};
  upload = { onprogress: (_event: { loaded: number; total: number }) => {} };
  readonly said: unknown[] = [];

  constructor() {
    Road.last = this;
  }
  open(...how: unknown[]) {
    this.said.push(how);
  }
  setRequestHeader(...header: unknown[]) {
    this.said.push(header);
  }
  send(file: Blob) {
    this.said.push(file);
  }
  abort() {
    this.onabort();
    this.onloadend();
  }
  answer(status: number, words: string) {
    Object.assign(this, { status, responseText: words });
    this.onload();
    this.onloadend();
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("XMLHttpRequest", Road);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a file on its way", () => {
  const file = new Blob(["bytes"]);

  it("tells how far it has come and brings the answer", async () => {
    const shares: number[] = [];
    const told = carry("/api/files?name=a.png", file, { onShare: (share) => shares.push(share) });
    expect(Road.last.said).toEqual([
      ["POST", "/api/files?name=a.png"],
      ["Content-Type", "application/octet-stream"],
      ["X-Gorynych", "1"],
      file,
    ]);
    Road.last.upload.onprogress({ loaded: 1, total: 4 });
    Road.last.upload.onprogress({ loaded: 4, total: 4 });
    expect(shares).toEqual([0.25, 1]);
    Road.last.answer(422, "нет");
    expect(await told).toEqual({ status: 422, words: "нет" });
  });

  it("may take long, but is given up when nothing moves any more", async () => {
    const told = carry("/api/files", file, {});
    const lost = vi.fn();
    told.catch(lost);
    for (let minute = 0; minute < 10; minute += 1) {
      await vi.advanceTimersByTimeAsync(50_000);
      Road.last.upload.onprogress({ loaded: minute, total: 10 });
    }
    expect(lost).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lost).toHaveBeenCalledOnce();
  });

  it("is called off at any moment, also before it has begun", async () => {
    const calledOff = new AbortController();
    const told = carry("/api/files", file, { signal: calledOff.signal });
    calledOff.abort();
    await expect(told).rejects.toThrow();
    const { last } = Road;
    await expect(carry("/api/files", file, { signal: calledOff.signal })).rejects.toThrow();
    expect(Road.last).toBe(last);
  });
});
