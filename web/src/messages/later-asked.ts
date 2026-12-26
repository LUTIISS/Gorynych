import type { Thread } from "@/thread/rounds";

/** Whether a member was asked something after a message. */
export const isLaterAsked = ({ parts }: Thread, memberId: string, seq: number): boolean =>
  parts.some((part) => {
    if (part.type !== "round" || part.question === undefined || part.question.seq <= seq) return false;
    const { body } = part.question;
    return (body.kind === "user" || body.kind === "relay") && body.to.includes(memberId);
  });
