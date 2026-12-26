import type { Provider } from "@/api/types";

/** Every word of this page. Whoever says one names it, like `text.setup.title`: only what is named comes with the script (words-apart.ts). */
export { accountStatusNames, modeHints, modeNames, modeShortNames, text } from "./words";

/** The programs have the same names everywhere. */
export const providerNames: Record<Provider, string> = {
  claude: "Claude",
  codex: "Codex",
  antigravity: "Antigravity",
};
