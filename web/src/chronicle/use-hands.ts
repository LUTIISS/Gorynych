import { type KeyboardEvent, type PointerEvent, useRef } from "react";
import { speedOf, type Track } from "./thing/pose";
import type { Thing } from "./thing/thing";

/** So far a finger moves by itself when somebody only presses. */
const SHAKES = 5;
/** Radians for a point of the page. */
const [ACROSS, DOWN] = [0.0115, 0.0095];
const TRACKS = 6;

/** What can be done with a thing: drag it round and let it run, bite it, turn it with the keys. `turnOver` works without a thing as well. */
export function useHands(thing: Thing | undefined, turnOver: () => void) {
  const press = useRef<{ x: number; y: number; yaw: number; pitch: number; isDrag: boolean; tracks: Track[] }>(undefined);
  const isNear = ({ clientX, clientY }: PointerEvent) => (thing?.isInTheHand() && thing.isUnder(clientX, clientY)) ?? false;

  const letGo = ({ timeStamp, clientX, clientY, type, currentTarget }: PointerEvent<HTMLElement>) => {
    const was = press.current;
    press.current = undefined;
    currentTarget.style.cursor = "";
    if (!was || !thing) return;
    if (was.isDrag) {
      const [x, y] = speedOf(was.tracks, timeStamp);
      thing.letGo(x * ACROSS, y * DOWN);
    } else if (type === "pointerup") {
      thing.bite(clientX, clientY);
    }
  };

  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (!thing || event.button !== 0 || press.current || !isNear(event)) return;
      const { clientX: x, clientY: y, timeStamp, currentTarget, pointerId } = event;
      currentTarget.setPointerCapture(pointerId);
      press.current = { x, y, yaw: thing.pose.yaw, pitch: thing.pose.pitch, isDrag: false, tracks: [[timeStamp, x, y]] };
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const { clientX, clientY, timeStamp, currentTarget } = event;
      const now = press.current;
      if (!now || !thing) {
        currentTarget.style.cursor = isNear(event) ? "grab" : "";
        return;
      }
      const [x, y] = [clientX - now.x, clientY - now.y];
      if (!now.isDrag) {
        if (Math.hypot(x, y) < SHAKES) return;
        now.isDrag = true;
        thing.grab();
        currentTarget.style.cursor = "grabbing";
      }
      thing.turnTo(now.yaw + x * ACROSS, now.pitch + y * DOWN);
      now.tracks = [...now.tracks, [timeStamp, clientX, clientY] as const].slice(-TRACKS);
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
    onKeyDown: (event: KeyboardEvent) => {
      const way = { ArrowRight: 1, ArrowLeft: -1 }[event.key] as 1 | -1 | undefined;
      if (!way && event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      if (event.repeat) return;
      if (way && thing) thing.push(way);
      else turnOver();
    },
    onKeyUp: ({ key }: KeyboardEvent) => {
      if (key === "ArrowRight" || key === "ArrowLeft") thing?.push(0);
    },
    onBlur: () => thing?.push(0),
  };
}
