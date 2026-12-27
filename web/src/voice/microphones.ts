import { kindOf } from "@/lib/device";
import { setSettings, setting, words as written } from "@/state/settings";
import { createStore } from "@/state/store";
import { isRefusal } from "./reason";

/**
 * The setting with the name of the microphone that the person wants, or without one: then it is the one of the system. By its
 * name, because the same microphone has another id at every start of the page. A phone has other ones than a Mac, so each kind
 * of device remembers its own.
 */
export const WANTED = { other: "voiceMicrophone", iphone: "voiceMicrophoneIphone", ipad: "voiceMicrophoneIpad" }[
  kindOf(navigator)
];

export const wantedMicrophone = () => setting(WANTED, written());

/** An empty name is the one of the system. */
export const wantMicrophone = (name: string) => setSettings({ [WANTED]: name || null });

export interface Microphone {
  id: string;
  name: string;
}

/** Those that the browser tells about. WebKit names none of them before one was used on this page. */
export const microphones = createStore<Microphone[]>([]);

/** Asks the browser once more. */
export async function lookAround() {
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  microphones.set(namedOf(devices));
}

// One was put in or pulled out, or the browser has begun to tell the names. Without https it has no such thing at all.
navigator.mediaDevices?.addEventListener("devicechange", () => void lookAround());

/** Chrome has entries that only stand for another one: for the one of the system, and for the one for calls. */
const STAND_INS = ["default", "communications"];

export function namedOf(devices: Pick<MediaDeviceInfo, "deviceId" | "kind" | "label">[]): Microphone[] {
  const named = devices
    .filter(({ kind, label, deviceId }) => kind === "audioinput" && label !== "" && !STAND_INS.includes(deviceId))
    .map(({ label, deviceId }) => ({ id: deviceId, name: plain(label) }));
  // Two of the same kind have one name. By that the first of them is meant.
  return named.filter(({ name }, at) => named.findIndex((other) => other.name === name) === at);
}

/** Chrome puts the numbers of the maker behind the name: "Razer Seiren V2 Pro (1532:0531)". */
const plain = (label: string) => label.replace(/ \([\da-f]{4}:[\da-f]{4}\)$/i, "");

/** What the microphone is called that listens. Chrome says of the one of the system "Default - NAME", in its own language. */
export function nameOf(track: Pick<MediaStreamTrack, "label" | "getSettings">): string {
  const isStandIn = STAND_INS.includes(track.getSettings().deviceId ?? "");
  return plain(isStandIn ? track.label.replace(/^.*? - /, "") : track.label);
}

/**
 * The microphone alone, without what a browser adds for calls. We play nothing that could come back as an echo, and WebKit
 * leaves the echo to macOS, which ties the microphone and every speaker of the Mac together for that: it takes seconds, each
 * time, and turns down what other programs play.
 */
const PLAIN: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: 1,
};

/** An id is only a wish here. Without such a microphone, or without a wish, every browser takes the one of the system. */
const ask = (deviceId?: string) =>
  navigator.mediaDevices.getUserMedia({ audio: deviceId === undefined ? PLAIN : { ...PLAIN, deviceId } });

/** For so long the names are waited for. Somebody has pressed the button and wants to speak. */
const LOOK = 500;

const idOf = (name: string) => microphones.get().find((one) => one.name === name)?.id;

/** Whether it is connected, as far as the browser tells. */
export const isThere = (name: string) => idOf(name) !== undefined;

/**
 * Switches on the microphone with this name, or the one of the system when there is none or it does not begin. To be called in
 * the press itself: after a no WebKit asks the person again only then.
 *
 * First the names are asked for, which switches nothing on. In the app they are told right away (`apps/mac/src/microphones.rs`), and in a browser
 * that is always allowed to listen as well. Only where they are not, the one of the system comes first. For headphones over Bluetooth that is no
 * small thing: for their microphone they turn to the sound of a call, and the music in them breaks off.
 */
export async function openMicrophone(name: string): Promise<MediaStream> {
  if (name !== "" && idOf(name) === undefined) {
    await Promise.race([lookAround(), new Promise((resolve) => setTimeout(resolve, LOOK))]);
  }
  const known = idOf(name);
  const stream = await ask(known).catch((error: unknown) => {
    if (known === undefined || isRefusal(error)) throw error;
    return ask();
  });
  // Once they are named, `devicechange` tells what is new.
  if (microphones.get().length > 0) return stream;
  const looked = lookAround();
  if (name === "") return stream;
  // The names are told only now, so the first time it may be another one that was switched on.
  await looked;
  const id = idOf(name);
  if (id === undefined || nameOf(trackOf(stream)) === name) return stream;
  const wanted = await ask(id).catch(() => undefined);
  if (!wanted) return stream;
  letGo(stream);
  return wanted;
}

/** A stream from a microphone has exactly one. */
export const trackOf = (stream: MediaStream) => stream.getAudioTracks()[0]!;

export function letGo(stream: MediaStream | undefined) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}
