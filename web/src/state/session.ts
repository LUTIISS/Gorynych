import { hello, turnPage } from "@/api/calls";
import { whenHeldBack } from "@/api/request";
import type { Hello, Needs } from "@/api/types";
import { guest } from "@/entrance/guest";
import { entranceAsOf, knock } from "@/entrance/knock";
import { onThisMac } from "@/lib/link";
import { asksTheMac, heardTheMac, lostTheMac, macRunsOn, putAside, tellTheMac } from "@/way/way";
import { createConnection, DOUBT, isStranger } from "./connection";
import { data } from "./data";
import { near } from "./near";
import { outside } from "./outside";
import { applyPush, emptyData } from "./reduce";
import { rings } from "./rings";
import { createStore, useStore } from "./store";

export interface Session {
  /**
   * - "unknown": from outside nothing is shown until the Mac has said who this is;
   * - "connected": the Mac itself expects the best until it hears something else;
   * - "stranger": the Mac does not know this device;
   * - "show_face": it does. What is on the page stays as it is, covered, until the person has shown a face;
   * - "make_key" and "link_or_face": as in `Needs`.
   */
  phase: "unknown" | "connected" | "stranger" | Needs;
  /** The connection has been missing for a while. What is on the screen stays. */
  lost: boolean;
  /** A request that lets somebody or something new in waits until the face is shown once more. */
  confirming: boolean;
}

const fresh = (): Session => ({ phase: onThisMac() ? "connected" : "unknown", lost: false, confirming: false });

export const session = createStore<Session>(fresh());

export function useSession<S>(select: (session: Session) => S): S {
  return useStore(session, select);
}

const put = (change: Partial<Session>) => session.set({ ...session.get(), ...change });

let begun = false;

/** When the Mac last let us in. A phone in the pocket hears nothing, a page behind another window goes on hearing. */
let heard = Date.now();

/** Under this name the Mac knows whether anybody can see this page. The window of the app is only hidden when it is closed. */
const page = crypto.randomUUID();
const isSeen = () => document.visibilityState === "visible";

const connection = createConnection({
  open(url, on) {
    const source = new EventSource(`${url}${url.includes("?") ? "&" : "?"}page=${page}&seen=${isSeen()}`);
    source.onopen = () => on.alive();
    source.addEventListener("alive", () => on.alive());
    source.onmessage = (event: MessageEvent<string>) => on.message(event.data);
    source.onerror = () => on.error();
    return () => source.close();
  },
  // From outside a connection alone takes a second, and on a busy Mac or in a train many more.
  patience: onThisMac() ? 1500 : 5000,
  // It says something every 15 seconds, and between a page and its own Mac there is nobody who could cut the line.
  trust: onThisMac() ? 20_000 : 0,
  hello: async (signal) => {
    const hasEnded = asksTheMac();
    // Several of them wait side by side, and Safari opens only six connections to one Mac.
    const said = await hello(onThisMac() ? 5000 : 15_000, signal).catch((error) => {
      // The one that was called off says nothing about the way.
      if (!signal.aborted) hasEnded(error);
      throw error;
    });
    hasEnded();
    guest.set(said.guest ?? null);
    if (said.connected) heard = Date.now();
    if (said.connected && session.get().phase === "unknown") put({ phase: "connected" });
    return said;
  },
  apply(push) {
    heard = Date.now();
    heardTheMac();
    if (push.type === "outside") outside.set(push.outside);
    if (push.type === "near") near.set(push.near);
    if (push.type === "power") macRunsOn(push.battery);
    if (push.type === "snapshot") void tellTheMac();
    if (push.type === "rings") rings.set(push);
    if (push.type === "knock") knock.set(push.knock);
    if (push.type === "entrance") entranceAsOf.set(entranceAsOf.get() + 1);
    const applied = applyPush(data.get(), push);
    data.setSoon(applied.data);
    return applied;
  },
  cursor: () => data.get().cursor,
  onLost: (lost) => {
    lostTheMac(lost);
    put({ lost });
  },
  onShut: shut,
});

/** The Mac does not let this device in, and this is what is missing. */
function shut(needs: Needs | null) {
  connection.stop();
  // Whoever is not let in lets nobody else in, and what was asked meanwhile comes with the next stream.
  knock.set(null);
  if (needs === "show_face") return put({ phase: needs, lost: false });
  // A disconnected device must not go on showing the chats it has loaded.
  data.set(emptyData);
  session.set({ phase: needs ?? "stranger", lost: false, confirming: false });
  letGo(false);
}

/** Requests that have been stopped at the door and wait for the face of the person. */
const waiting = new Set<(letIn: boolean) => void>();

const waitForFace = () => new Promise<boolean>((resolve) => waiting.add(resolve));

function letGo(letIn: boolean) {
  const all = [...waiting];
  waiting.clear();
  for (const tell of all) tell(letIn);
}

async function heldBack(status: number, code: string): Promise<boolean> {
  if (code === "show_face") {
    if (status === 403) put({ confirming: true });
    else shut("show_face");
    return waitForFace();
  }
  const said = await look();
  if (!said || said.connected) return said !== undefined;
  shut(said.needs);
  return said.needs === "show_face" && waitForFace();
}

/** The answer to a face, with a new cookie in it, is on its way. Whoever asks the Mac meanwhile brings the dead one. */
let handing: Promise<unknown> = Promise.resolve();

/** What the Mac says about this device. Whoever was known before is not taken for a stranger at the first word, see `DOUBT`. */
async function look(): Promise<Hello | undefined> {
  const ask = async () => {
    await handing;
    return hello(5000).catch(() => undefined);
  };
  const wasKnown = data.get().ready || session.get().phase === "show_face";
  const said = await ask();
  if (said) guest.set(said.guest ?? null);
  if (!said || !isStranger(said) || !wasKnown) return said;
  await new Promise((resolve) => setTimeout(resolve, DOUBT));
  return ask();
}

/** Begins with asking whether this device is let in. Harmless when the session is already going on. */
export function beginSession() {
  if (begun) return;
  begun = true;
  session.set(fresh());
  connection.start();
}

/** The Mac lets this device in, for the first time or again. Everything goes on from where it was. */
function goOn() {
  begun = true;
  heard = Date.now();
  session.set({ phase: "connected", lost: false, confirming: false });
  connection.wake();
  letGo(true);
}

/** Right after the link, which may not be enough. The answer decides what is shown next, so that nothing flashes by. */
export async function arrive() {
  begun = true;
  const said = await look();
  if (!said || said.connected) goOn();
  else shut(said.needs);
}

/** The person does not want to show a face now. What has waited for it is refused. */
export function callOff() {
  put({ confirming: false });
  letGo(false);
}

/** The person wants to connect this device anew, though the Mac knows it. */
export const startOver = () => shut("link_or_face");

/**
 * Hands a key or a face to the Mac and goes on when it is good, whoever still waits for that on the page. A face brings a
 * new cookie, and every stream of the old one is cut. So our own is closed before that: a page that came back too early
 * would bring the dead cookie and be taken for a stranger.
 */
export async function comeInWith(hand: () => Promise<unknown>) {
  connection.stop();
  const handed = hand();
  handing = handed.catch(() => {});
  try {
    await handed;
  } catch (error) {
    if (session.get().phase === "connected") connection.wake();
    throw error;
  }
  goOn();
}

/** `anew`: also when the line seems to be alive. */
export async function tryNow(anew = false) {
  await handing;
  const { phase } = session.get();
  if (phase === "connected") connection.wake(anew);
  else if (phase === "unknown") connection.start();
  else await lookAgain();
}

/** The link may have been opened in another tab of the same browser meanwhile, or the face shown there. */
async function lookAgain() {
  const said = await look();
  if (!said) return;
  if (said.connected) goOn();
  else if ((said.needs ?? "stranger") !== session.get().phase) shut(said.needs);
}

/** The Mac asks for the face when it has not heard of the page for so long. */
const IDLE = 60 * 60_000;

export function watchPage() {
  whenHeldBack(heldBack);
  const wake = (anew = false) => {
    // The page behind a connection link has no session yet.
    if (!begun) return;
    const wasLongAgo = !onThisMac() && Date.now() - heard >= IDLE;
    // The Mac would say the same a moment later, and until then the chats would be seen.
    if (wasLongAgo && session.get().phase === "connected") shut("show_face");
    else void tryNow(anew);
  };
  document.addEventListener("visibilitychange", () => {
    // Without an answer nothing is lost: the next stream says it once more. On this Mac the old one goes on, so there it is asked for.
    if (begun) turnPage(page, isSeen()).catch(() => onThisMac() && isSeen() && wake(true));
    if (isSeen()) wake();
    else putAside();
  });
  // Windows that stand side by side are never hidden. The face may have been shown in the one that was left.
  window.addEventListener("focus", () => {
    const { phase } = session.get();
    if (begun && phase !== "connected" && phase !== "unknown") void tryNow();
  });
  window.addEventListener("online", () => wake());
  // Safari may bring back a page frozen as a whole, with a stream that is long dead.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) wake(true);
  });
}
