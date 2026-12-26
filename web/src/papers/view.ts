import { later } from "@/lib/later";

/** A file with everything that can be done with it: the largest part of the page after the chat itself. */
export const PaperView = later(() => import("@/later/files").then((file) => file.PaperView));
