import { copyText } from "@/lib/clipboard";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** For places without a button that could say it by itself. */
export async function copyWithWord(words: string) {
  showNotice((await copyText(words)) ? text.common.copied : text.common.copyFailed);
}
