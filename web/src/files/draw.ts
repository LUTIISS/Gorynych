import { type Drawing, drawAnew, type Order } from "./anew";
import DrawWorker from "./draw.worker.ts?worker";

/** Whatever takes longer will never be done. */
const PATIENCE = 20_000;

/** SVG is a text, and as such an agent reads it best. Only some browsers would draw it here. */
export const mayBeDrawn = ({ type }: File) => type.startsWith("image/") && !type.startsWith("image/svg");

/**
 * Draws a picture no larger than it is wanted. Nothing when this browser cannot open it. Every picture has a worker of its
 * own, which goes with all the memory that the open picture took: on a phone ten photos would end the page otherwise.
 */
export function draw(order: Order, calledOff: AbortSignal): Promise<Drawing | undefined> {
  if (calledOff.aborted) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const worker = new DrawWorker();
    const end = (drawing?: Drawing | null) => {
      clearTimeout(timer);
      calledOff.removeEventListener("abort", callOff);
      worker.terminate();
      resolve(drawing ?? undefined);
    };
    const callOff = () => end();
    const timer = setTimeout(end, PATIENCE);
    calledOff.addEventListener("abort", callOff);
    worker.onmessage = ({ data }: MessageEvent<Drawing | null>) => end(data);
    // Its script has to be fetched, and there may be no way to the Mac just now, or a newer version there. The page has it, too.
    worker.onerror = () => void drawAnew(order).then(end, callOff);
    worker.postMessage(order);
  });
}
