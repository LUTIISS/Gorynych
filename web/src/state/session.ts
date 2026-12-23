import { hello } from "@/api/calls";
import { whenNotConnected } from "@/api/request";
import { createConnection } from "./connection";
import { data } from "./data";
import { applyPush, emptyData } from "./reduce";
import { createStore, useStore } from "./store";

export interface Session {
  /** "stranger": the Mac does not know this device. Until it says so, the page expects the best. */
  phase: "connected" | "stranger";
  /** The connection has been missing for a while. What is on the screen stays. */
  lost: boolean;
}

export const session = createStore<Session>({ phase: "connected", lost: false });

export function useSession<S>(select: (session: Session) => S): S {
  return useStore(session, select);
}

let begun = false;

const connection = createConnection({
  open(url, on) {
    const source = new EventSource(url);
    source.onmessage = (event: MessageEvent<string>) => on.message(event.data);
    source.onerror = () => on.error();
    return () => source.close();
  },
  hello: async () => (await hello(5000)).connected,
  apply(push) {
    const applied = applyPush(data.get(), push);
    data.setSoon(applied.data);
    return applied;
  },
  cursor: () => data.get().cursor,
  onLost: (lost) => session.set({ ...session.get(), lost }),
  onStranger: becomeStranger,
});

function becomeStranger() {
  connection.stop();
  // A disconnected device must not go on showing the chats it has loaded.
  data.set(emptyData);
  session.set({ phase: "stranger", lost: false });
}

/** Begins with asking whether this device is connected. Harmless when the session is already going on. */
export function connectSession() {
  begun = true;
  session.set({ phase: "connected", lost: false });
  connection.start();
}

export function tryNow() {
  if (session.get().phase === "connected") connection.wake();
  else void lookAgain();
}

/** The link may have been opened in another tab of the same browser meanwhile. */
async function lookAgain() {
  const { connected } = await hello(5000).catch(() => ({ connected: false }));
  if (connected) connectSession();
}

export function watchPage() {
  whenNotConnected(becomeStranger);
  const wake = () => {
    // The page behind a connection link has no session yet.
    if (begun) tryNow();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") wake();
  });
  window.addEventListener("online", wake);
  // Safari may bring back a page frozen as a whole, with a stream that is long dead.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) wake();
  });
}
