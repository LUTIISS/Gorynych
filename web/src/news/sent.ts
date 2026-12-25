import type { Sent } from "@/api/types";
import { moment } from "@/lib/time";
import { text } from "@/text";

/** "Последнее: 15:50, вопрос агента". */
export const whenAndWhat = ({ at, what }: Sent, now: number) => text.news.last(moment(at, now), text.news.kinds[what]);

/** The service has it and brings it to the phone. Whether the phone has shown it nobody can know but the person. */
export const isTaken = ({ status }: Sent) => status !== undefined && status >= 200 && status < 300;

/** What has become of it, and whether anything has to be done. */
export function howItWent(sent: Sent): string {
  const { status, why } = sent;
  const words = text.news.went;
  if (isTaken(sent)) return words.taken;
  if (status === undefined) return words.silent;
  if (status === 404 || status === 410) return words.gone;
  return words.refused(why ?? String(status));
}
