import { askForFace, askForKey, handFace, handKey } from "@/api/calls";
import { isRefusal } from "@/api/request";
import type { Face, FaceQuestion, KeyQuestion, NewKey } from "@/api/types";
import type { Way } from "@/face/asker";
import { forgetKey, makeKey, signWithKey } from "@/face/keys";
import { isForgotten } from "@/face/reason";
import { becomesApp, guessDeviceName, isInstalled } from "@/lib/device";
import { locale } from "@/lib/language";
import { comeInWith, tryNow } from "@/state/session";
import { welcome } from "@/state/welcome";
import { text } from "@/text";

/** The person sees it when the system offers the key, maybe next to one from before. */
const nameOfKey = () => text.face.keyName(guessDeviceName(navigator), new Date().toLocaleDateString(locale));

/** The page on the Home Screen has a cookie of its own, so for the Mac it is one more device. */
const nameOfDevice = () => {
  const name = guessDeviceName(navigator);
  return isInstalled() ? text.deviceNames.installed(name) : name;
};

/** Right after the link: a key is made. */
export const newKey: Way<KeyQuestion, NewKey> = {
  question: () =>
    askForKey().catch((error: unknown) => {
      // Ten minutes are over, and the link was in vain. The session finds out and shows the way in from the beginning.
      if (isRefusal(error)) void tryNow();
      throw error;
    }),
  answer: (question, signal) => makeKey(question, nameOfKey(), signal),
  hand: (key) =>
    comeInWith(async () => {
      await handKey(key);
      welcome.set(becomesApp());
    }),
};

/** The key is there, and the person has to show a face, a finger or a code. */
export const ownKey: Way<FaceQuestion, Omit<Face, "name"> & { host: string }> = {
  question: askForFace,
  answer: async (question, signal) => ({ ...(await signWithKey(question, signal)), host: question.host }),
  async hand({ host, ...face }) {
    try {
      await comeInWith(() => handFace({ ...face, name: nameOfDevice() }));
    } catch (error) {
      if (isForgotten(error)) void forgetKey(host, face.id);
      throw error;
    }
  },
};
