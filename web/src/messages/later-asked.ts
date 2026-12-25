import { createContext, use } from "react";
import type { Thread } from "@/thread/rounds";

/** Tells whether a member was asked something after a message. */
type IsLaterAsked = (memberId: string, seq: number) => boolean;

export const LaterAsked = createContext<IsLaterAsked>(() => false);

export const useLaterAsked = () => use(LaterAsked);

export const laterAsked =
  ({ parts }: Thread): IsLaterAsked =>
  (memberId, seq) =>
    parts.some((part) => {
      if (part.type !== "round" || part.question === undefined || part.question.seq <= seq) return false;
      const { body } = part.question;
      return (body.kind === "user" || body.kind === "relay") && body.to.includes(memberId);
    });
