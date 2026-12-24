import { type Both, copyBoth, copyText } from "@/lib/clipboard";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** For places without a button that could say it by itself. */
export async function copyWithWord(words: string | Both) {
  const isCopied = await (typeof words === "string" ? copyText(words) : copyBoth(words));
  showNotice(isCopied ? text.common.copied : text.common.copyFailed);
}
