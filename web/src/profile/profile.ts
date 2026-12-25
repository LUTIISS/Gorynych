import { useCallback, useEffect, useState } from "react";
import { profileAddress, putProfileBack, readProfile } from "@/api/calls";
import { problemText } from "@/api/request";
import type { Profile, ProfilePart, TakenProfile } from "@/api/types";
import { TOUCH } from "@/lib/hooks";
import { takenWords } from "@/profile/words";
import { showNotice } from "@/state/notice";
import { createStore } from "@/state/store";
import { text } from "@/text";

const words = text.profile;

/** Grows whenever something of it has changed here. */
const changes = createStore(0);
export const hasChanged = () => changes.set(changes.get() + 1);

export function useProfile(): { profile?: Profile; problem?: string; again(): void } {
  const [profile, setProfile] = useState<Profile>();
  const [problem, setProblem] = useState<string>();
  const again = useCallback(() => {
    setProblem(undefined);
    readProfile().then(setProfile, (error: unknown) => setProblem(problemText(error)));
  }, []);
  useEffect(() => {
    again();
    return changes.subscribe(again);
  }, [again]);
  return { profile, problem, again };
}

/** One press takes all of it back, as long as it is said that something has come. */
export function sayTaken({ parts, problems = [] }: TakenProfile) {
  const said = [words.taken(takenWords(parts)), ...problems.slice(0, 1)].join(" ");
  showNotice(said, { label: words.putBack, run: () => void putBack() });
}

export async function putBack() {
  try {
    const { kept } = await putProfileBack();
    showNotice(words.isBack(kept));
  } catch (error) {
    showNotice(problemText(error));
  }
  hasChanged();
}

/** On a phone a file goes where the person says. Elsewhere it is saved like any other file of a page. */
export async function saveProfile(without: readonly ProfilePart[]): Promise<void> {
  const address = profileAddress(without);
  if (matchMedia(TOUCH).matches && typeof navigator.canShare === "function") {
    try {
      const file = new File([await (await fetch(address)).blob()], words.fileName, { type: "application/octet-stream" });
      if (navigator.canShare({ files: [file] })) return await navigator.share({ files: [file] });
    } catch (error) {
      // Closed without a choice. Anything else, for example a press that was too long ago, leaves the usual way.
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }
  const link = document.createElement("a");
  link.href = address;
  link.download = words.fileName;
  document.body.append(link);
  link.click();
  link.remove();
}
