import { renewApp } from "@/api/calls";
import { problemText } from "@/api/request";
import { text } from "@/text";
import { showNotice } from "./notice";
import { createStore } from "./store";

/** The app has been asked to change to the newer version and has not answered yet. */
export const isRenewing = createStore(false);

export async function renew() {
  if (isRenewing.get()) return;
  isRenewing.set(true);
  try {
    await renewApp();
  } catch (error) {
    showNotice(text.update.failed(problemText(error)));
  }
  isRenewing.set(false);
}
