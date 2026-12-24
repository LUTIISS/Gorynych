import { type SyntheticEvent, useState } from "react";
import { paperAddress } from "@/api/calls";
import type { Sight } from "@/api/types";
import { countdown } from "@/lib/time";
import { Foot } from "./foot";
import { KindIcon } from "./kinds";
import { NotShown } from "./states";

interface PlayingProps {
  chatId: string;
  sight: Sight;
  /** For a kind that this browser does not know. */
  save: React.ReactNode;
}

/** Sound and film, from any place. The browser takes only the piece of the file that is played, and nothing begins by itself. */
export function Playing({ chatId, sight: { path, name, kind, version }, save }: PlayingProps) {
  const address = paperAddress(chatId, path, version);
  const [broken, setBroken] = useState<string>();
  const [at, setAt] = useState<string>();
  if (broken === address) return <NotShown why="not_drawn" action={save} />;
  const player = {
    src: address,
    controls: true,
    preload: "metadata",
    "aria-label": name,
    onError: () => setBroken(address),
    // The remark is about the place where it was stopped.
    onTimeUpdate: ({ currentTarget }: SyntheticEvent<HTMLMediaElement>) => {
      const { currentTime } = currentTarget;
      setAt(currentTime > 0 ? countdown(Math.floor(currentTime) * 1000) : undefined);
    },
  } as const;
  return (
    <>
      {kind === "film" ? (
        <div className="flex min-h-0 flex-1 items-center justify-center bg-black">
          <video {...player} playsInline className="size-full" />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 bg-sunken p-5">
          <KindIcon kind={kind} className="size-10 text-muted-foreground" />
          <audio {...player} className="w-full max-w-read" />
        </div>
      )}
      <Foot about={{ at }} />
    </>
  );
}
