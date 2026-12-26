import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FILES, forGitHub, isAbout, lines, ofCargo, ofGo, ofOsv, ofPnpm, testsIn, whyOfGo, whyOfRust } from "../../scripts/weekly.ts";

const root = join(import.meta.dirname, "../..");

/** The answers below are what these programs have really said on 26 December 2026, of old versions that were given to them for that. */
describe("the weekly look at what has changed elsewhere", () => {
  it("says first what is red, with its version and the test", () => {
    const looks = [
      { what: "claude 2.1.358", where: "real_line, the_real_programs_read" },
      { what: "codex 0.180.0", where: "real_line, the_real_programs_read", why: "codex/own: Failed" },
      { what: "ansi_term 0.12.1", where: "Cargo.lock", why: "nobody looks after it", isOnlySaid: true },
    ];
    expect(lines(looks)).toEqual([
      "RED   codex 0.180.0  real_line, the_real_programs_read: codex/own: Failed",
      "said  ansi_term 0.12.1  Cargo.lock: nobody looks after it",
      "well  claude 2.1.358  real_line, the_real_programs_read",
    ]);
    expect(forGitHub(looks)).toEqual([
      "::error title=codex 0.180.0%2C real_line%2C the_real_programs_read::codex/own: Failed",
      "::notice title=ansi_term 0.12.1%2C Cargo.lock::nobody looks after it",
    ]);
  });

  it("starts every test with the real programs, there and in the workflow", () => {
    const there = readdirSync(join(root, "crates/core/tests")).filter((name) => name.startsWith("real"));
    expect(there.sort()).toEqual(FILES.map((name) => `${name}.rs`).sort());
    const workflow = readFileSync(join(root, ".github/workflows/weekly.yml"), "utf8");
    for (const name of FILES) expect(workflow).toContain(` --test ${name} `);
  });

  it("does not ask one program about the other", () => {
    const list = "codex_asks_before_it_opens_a_key: test\nwhat_the_real_programs_may_do: test\n\n2 tests, 0 benchmarks\n";
    expect(testsIn(list)).toEqual(["codex_asks_before_it_opens_a_key", "what_the_real_programs_may_do"]);
    expect(testsIn(list).filter((name) => isAbout(name, "claude"))).toEqual(["what_the_real_programs_may_do"]);
    expect(testsIn(list).filter((name) => isAbout(name, "codex"))).toHaveLength(2);
  });

  it("finds the reason in what a test of Rust has said", () => {
    const text = `
running 1 test
claude/own: [
    ChatEvent {
        seq: 1,

thread 'the_real_programs_read' (12046426) panicked at crates/core/tests/real_line.rs:69:9:
assertion \`left == right\` failed: codex/own
  left: ["займись делом", "command"]
 right: ["займись делом", "command", "и ещё это"]
note: run with \`RUST_BACKTRACE=1\` environment variable to display a backtrace
test the_real_programs_read ... FAILED
`;
    expect(whyOfRust(text)).toBe(
      'assertion `left == right` failed: codex/own left: ["займись делом", "command"] right: ["займись делом", "command", "и ещё это"]',
    );
    expect(whyOfRust("Running tests/real.rs\nreal was ended, it took more than 10 minutes\n")).toContain("more than 10 minutes");
  });

  it("knows a hole in a crate from one that nobody looks after any more", () => {
    const time = {
      advisory: { id: "RUSTSEC-2020-0071", title: "Potential segfault in the time crate", url: "https://github.com/time-rs/time/issues/293" },
      versions: { patched: [">=0.2.23"] },
      package: { name: "time", version: "0.1.42" },
    };
    const old = {
      advisory: { id: "RUSTSEC-2021-0139", title: "ansi_term is Unmaintained", url: null },
      versions: { patched: [] },
      package: { name: "ansi_term", version: "0.12.1" },
    };
    const back = { advisory: null, versions: null, package: { name: "gone", version: "1.0.0" } };
    const said = ofCargo({ vulnerabilities: { list: [time] }, warnings: { unmaintained: [old], yanked: [back] } });
    expect(lines(said)).toEqual([
      "RED   time 0.1.42  Cargo.lock: Potential segfault in the time crate (RUSTSEC-2020-0071, well since >=0.2.23)",
      "said  ansi_term 0.12.1  Cargo.lock: ansi_term is Unmaintained (RUSTSEC-2021-0139)",
      "said  gone 1.0.0  Cargo.lock: it was taken back by whoever has made it",
    ]);
  });

  it("knows a package that comes to a person from one that only builds the page", () => {
    const advice = (module_name: string, version: string, dev: boolean) => ({
      title: `Prototype Pollution in ${module_name}`,
      module_name,
      patched_versions: ">=4.17.19",
      github_advisory_id: "GHSA-p6mc-m468-83gw",
      findings: [{ version, dev }],
    });
    const said = ofPnpm("web", { advisories: { 1106920: advice("lodash", "4.17.15", false), 1097677: advice("minimist", "0.0.8", true) } });
    expect(lines(said).map((line) => line.slice(0, 45))).toEqual([
      "RED   lodash 4.17.15  web/pnpm-lock.yaml: Pro",
      "said  minimist 0.0.8  web/pnpm-lock.yaml: Pro",
    ]);
  });

  it("knows a hole that the helper runs into, by the package that has it", () => {
    const text = `=== Symbol Results ===

Vulnerability #1: GO-2026-7052
    Excessive CPU usage in ReverseProxy when forwarding many trailers in
    net/http/httputil
  More info: https://pkg.go.dev/vuln/GO-2026-7052
  Module: golang.org/x/net
    Found in: golang.org/x/net@v0.22.0
    Fixed in: golang.org/x/net@v0.64.0
    Example traces found:
      #1: main.go:12:29: old.main calls http2.Server.ServeConn, which eventually calls http2.responseWriterState.writeChunk

Vulnerability #2: GO-2026-6617
    HTTP/2 server crash due to HPACK encoder race in net/http
  More info: https://pkg.go.dev/vuln/GO-2026-6617
  Module: golang.org/x/net
    Found in: golang.org/x/net@v0.22.0
    Fixed in: N/A

Your code is affected by 2 vulnerabilities from 1 module.
`;
    expect(lines(ofGo(text))).toEqual([
      "RED   golang.org/x/net v0.22.0  helpers/tunnel/go.mod: Excessive CPU usage in ReverseProxy when forwarding many trailers in net/http/httputil (GO-2026-7052, well since v0.64.0)",
      "RED   golang.org/x/net v0.22.0  helpers/tunnel/go.mod: HTTP/2 server crash due to HPACK encoder race in net/http (GO-2026-6617)",
    ]);
    expect(ofGo("No vulnerabilities found.\n")).toEqual([]);
  });

  it("names the test of Go in which two have written at the same place at once", () => {
    const text = `==================
WARNING: DATA RACE
Read at 0x00c000012438 by goroutine 9:
  old.TestWatch.func1()
      /old/race_test.go:7 +0x30

Previous write at 0x00c000012438 by goroutine 8:
  old.TestWatch()
      /old/race_test.go:8 +0x104
==================
--- FAIL: TestWatch (0.00s)
    race_test.go:10: nobody was there: 2
    testing.go:1867: race detected during execution of test
FAIL
FAIL\told\t0.321s
FAIL
`;
    expect(whyOfGo(text)).toEqual([
      { name: "TestWatch", why: "race_test.go:10: nobody was there: 2 testing.go:1867: race detected during execution of test" },
    ]);
  });

  it("tells of a hole in whisper.cpp until somebody has looked whether it reaches us", () => {
    const said = ofOsv("whisper.cpp v1.9.6", "packaging/macos/ear.sh", {
      vulns: [{ id: "CVE-2026-150756", summary: "whisper-server out-of-bounds" }, { id: "CVE-2027-1", details: "Something\nnew" }],
    });
    expect(lines(said)[0]).toBe("RED   whisper.cpp v1.9.6  packaging/macos/ear.sh: Something new (CVE-2027-1)");
    expect(lines(said)[1]).toContain("said  whisper.cpp v1.9.6  packaging/macos/ear.sh: CVE-2026-150756 is known: ");
    expect(ofOsv("whisper.cpp v1.9.6", "", {})).toEqual([]);
  });
});
