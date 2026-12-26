/**
 * Two fingers to the side lead back and forward, as in every browser. WebKit does that by itself when the app asks it to, and then keeps a
 * picture of the window for every step, 40 to 50 MB each: twenty chats were a gigabyte. So the app does not ask, and here is the same without
 * pictures. Only for a window of the app: a browser has its own.
 */

export type Way = "back" | "forward";

/** So far the fingers have to go, in pixels of the page. */
export const FAR = 150;
/** Fingers do not say when they leave. After so many milliseconds without a word it is another movement. */
export const QUIET = 160;

/**
 * One movement after another. Whose it is, is decided by its beginning: up or down, or over something that moves to the side itself, it is
 * none of ours to the end. After a step whatever still rolls on is not heard.
 */
export class Movement {
  private sum = 0;
  private at = Number.NEGATIVE_INFINITY;
  private whose: "nobody" | "ours" | "theirs" | "over" = "nobody";
  /** How quick it was the last time. What rolls on only gets slower. */
  private quick = 0;

  /** How far it is, from -1 (all of the way back) to 1, and where it leads now. `isTheirs` is asked once. */
  take(aside: number, down: number, at: number, isTheirs: (way: Way) => boolean): { share: number; goes?: Way } {
    const quick = Math.abs(aside);
    const isNew = at - this.at > QUIET || (this.whose === "over" && quick > 2 * this.quick + 6);
    this.at = at;
    if (isNew) [this.sum, this.whose] = [0, "nobody"];
    this.quick = isNew || quick < this.quick ? quick : this.quick;
    if (this.whose === "nobody" && quick + Math.abs(down) >= 1) {
      this.whose = quick <= 2 * Math.abs(down) || isTheirs(aside < 0 ? "back" : "forward") ? "theirs" : "ours";
    }
    if (this.whose !== "ours") return { share: 0 };
    this.sum += aside;
    const share = Math.max(-1, Math.min(1, this.sum / FAR));
    if (Math.abs(share) < 1) return { share };
    this.whose = "over";
    this.quick = quick;
    return { share, goes: share < 0 ? "back" : "forward" };
  }
}

/** Something under the fingers moves to the side itself, or says that whatever happens there ends there. */
function movesAside(from: EventTarget | null, way: Way): boolean {
  for (let one = from instanceof Element ? from : null; one; one = one.parentElement) {
    if (one.scrollWidth <= one.clientWidth) continue;
    const { overflowX, overscrollBehaviorX } = getComputedStyle(one);
    if (overflowX !== "auto" && overflowX !== "scroll") continue;
    const left = one.scrollLeft;
    if (overscrollBehaviorX !== "auto" || (way === "back" ? left > 0 : left + one.clientWidth < one.scrollWidth - 1)) return true;
  }
  return false;
}

/** Where nothing is, no arrow comes. Not every WebKit can say so, and then a step into nowhere is no harm. */
function leadsNowhere(way: Way): boolean {
  const { navigation } = window as { navigation?: { canGoBack: boolean; canGoForward: boolean } };
  return navigation ? !(way === "back" ? navigation.canGoBack : navigation.canGoForward) : false;
}

const ARROW = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';

export function followTwoFingers() {
  const movement = new Movement();
  const arrow = document.createElement("div");
  arrow.className = "two-fingers";
  arrow.setAttribute("aria-hidden", "true");
  arrow.innerHTML = ARROW;
  let leaves: ReturnType<typeof setTimeout> | undefined;
  const show = (share: number) => {
    clearTimeout(leaves);
    leaves = setTimeout(() => arrow.remove(), QUIET);
    if (share === 0) return arrow.remove();
    arrow.dataset.way = share < 0 ? "back" : "forward";
    arrow.toggleAttribute("data-far", Math.abs(share) === 1);
    arrow.style.setProperty("--share", String(Math.abs(share)));
    if (!arrow.isConnected) document.body.append(arrow);
  };
  window.addEventListener(
    "wheel",
    (event) => {
      // Two fingers that come together make something larger, and a wheel with the shift key belongs to a mouse.
      if (event.defaultPrevented || event.ctrlKey || event.shiftKey || event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return;
      const isTheirs = (way: Way) => leadsNowhere(way) || movesAside(event.target, way);
      const { share, goes } = movement.take(event.deltaX, event.deltaY, event.timeStamp, isTheirs);
      if (share !== 0 || arrow.isConnected) show(share);
      if (goes) window.history[goes]();
    },
    { passive: true },
  );
}
