import { readChosen, writerName, writerOf } from "@/overview/writer";
import { useData } from "@/state/data";
import { useSetting } from "@/state/settings";
import { text } from "@/text";

const asItIs = (value: unknown) => value;

/** Who would write one, by name. Undefined when there is nobody who could. */
export function useWriterName(): string | undefined {
  const accounts = useData((data) => data.accounts);
  const chosen = useSetting("digest", asItIs);
  const writer = writerOf(accounts, readChosen(chosen));
  if (writer) return writerName(writer);
  // Right after the start of the Mac nobody is known to be signed in, and most likely somebody is.
  return accounts.some(({ status }) => status === "checking") ? text.overview.somebody : undefined;
}
