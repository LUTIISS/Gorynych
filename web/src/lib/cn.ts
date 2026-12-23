import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The project has its own names for sizes of text, so the merger has to know them:
// otherwise it takes "text-small" for a colour and drops it next to "text-muted-foreground".
const merge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["label", "small", "body", "field", "title", "heading", "display"] }],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs));
}
