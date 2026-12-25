import { oneOf } from "@/state/settings";

/** What is told, wherever it is told. */
export const noticeKinds = ["all", "asks", "none"] as const;
export type NoticeKind = (typeof noticeKinds)[number];

export const readNotices = oneOf(noticeKinds, "all");
