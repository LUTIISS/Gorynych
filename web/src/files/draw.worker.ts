// Runs beside the page: to open a photo of a phone takes a part of a second, and the page would stand still for it.
import { type Drawing, drawAnew, type Order } from "./anew";

/** That of a worker. The types of a page know another one. */
declare function postMessage(answer: Drawing | null): void;

addEventListener("message", ({ data }: MessageEvent<Order>) => {
  drawAnew(data).then(postMessage, () => postMessage(null));
});
