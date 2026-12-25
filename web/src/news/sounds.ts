import type { Sound } from "@/api/types";
import type { NoticeKind } from "@/settings/notices";
import bell from "./sounds/bell.wav";
import pot from "./sounds/pot.wav";
import strum from "./sounds/strum.wav";

export const sounds: readonly Sound[] = ["asks", "ready", "wrong"];

/** Made by packaging/sounds/make.ts. The app on the Mac has the same ones (`Sound::file` in apps/server/src/news.rs). */
export const files: Record<Sound, string> = { asks: strum, ready: bell, wrong: pot };

/** The settings that switch them off. The Mac reads them as well. */
export const keyOf: Record<Sound, string> = { asks: "soundAsks", ready: "soundReady", wrong: "soundWrong" };

/** Without a notice there is no sound either. */
export const isToldOf = (sound: Sound, kind: NoticeKind) => kind === "all" || (kind === "asks" && sound === "asks");
