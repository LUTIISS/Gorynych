import type { Provider } from "@/api/types";

/** Every word of this page. Whoever says one names it, like `text.setup.title`: only what is named comes with the script (words-apart.ts). */
export { accountStatusNames, modeHints, modeNames, modeShortNames, text } from "./words";

/** The programs have the same names everywhere. */
export const providerNames: Record<Provider, string> = {
  claude: "Claude",
  codex: "Codex",
  antigravity: "Antigravity",
};

/** And this is what is installed on the Mac, with settings of its own. */
export const programNames: Record<Provider, string> = { ...providerNames, claude: "Claude Code" };
