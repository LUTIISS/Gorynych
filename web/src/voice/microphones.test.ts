import { describe, expect, it } from "vitest";
import { namedOf, nameOf } from "./microphones";

const entry = (deviceId: string, label: string, kind: MediaDeviceKind = "audioinput") => ({ deviceId, label, kind });
const track = (label: string, deviceId?: string) => ({ label, getSettings: () => ({ deviceId }) });

describe("the names of the microphones", () => {
  it("are those that macOS shows, whatever the browser adds", () => {
    const inChrome = [
      entry("default", "Default - Razer Seiren V2 Pro (1532:0531)"),
      entry("communications", "Communications - Razer Seiren V2 Pro (1532:0531)"),
      entry("a1", "Razer Seiren V2 Pro (1532:0531)"),
      entry("b2", "MacBook Pro Microphone (Built-in)"),
      entry("c3", "MacBook Pro Speakers (Built-in)", "audiooutput"),
      entry("d4", "FaceTime HD Camera", "videoinput"),
    ];
    expect(namedOf(inChrome)).toEqual([
      { id: "a1", name: "Razer Seiren V2 Pro" },
      { id: "b2", name: "MacBook Pro Microphone (Built-in)" },
    ]);
    const inWebKit = [entry("x", "Razer Seiren V2 Pro"), entry("y", "Studio Display Microphone")];
    expect(namedOf(inWebKit).map(({ name }) => name)).toEqual(["Razer Seiren V2 Pro", "Studio Display Microphone"]);
  });

  it("are not there before the browser tells them, and stand only once in the list", () => {
    expect(namedOf([entry("", "")])).toEqual([]);
    expect(namedOf([entry("1", "USB Audio Device"), entry("2", "USB Audio Device")])).toEqual([{ id: "1", name: "USB Audio Device" }]);
  });
});

describe("the microphone that listens", () => {
  it("has its own name, also when it was taken as the one of the system", () => {
    expect(nameOf(track("Razer Seiren V2 Pro", "x"))).toBe("Razer Seiren V2 Pro");
    expect(nameOf(track("Default - Razer Seiren V2 Pro (1532:0531)", "default"))).toBe("Razer Seiren V2 Pro");
    expect(nameOf(track("По умолчанию - AirPods Pro - Лена (Bluetooth)", "default"))).toBe("AirPods Pro - Лена (Bluetooth)");
    // A dash belongs to the name when nothing was put before it.
    expect(nameOf(track("AirPods Pro - Лена", "x"))).toBe("AirPods Pro - Лена");
    expect(nameOf(track(""))).toBe("");
  });
});
